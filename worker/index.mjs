import { Buffer } from "node:buffer";
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { createPuzzle, dailyKey, routeState, validPath } from "../site/engine.mjs";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const MAX_BODY = 32_768;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function sha256(text) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Buffer.from(hash).toString("hex");
}

function encode(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

function handleFrom(raw) {
  if (typeof raw !== "string" || !/^[a-z0-9][a-z0-9_-]{2,19}$/i.test(raw.trim())) {
    throw new RequestError(400, "Use 3–20 letters, numbers, hyphens, or underscores for your display name.");
  }
  return raw.trim().toLowerCase();
}

async function readJson(request) {
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json") || !request.body) {
    throw new RequestError(400, "Send a JSON request.");
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw new RequestError(413, "This request is too large.");
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new RequestError(400, "Send a JSON object.");
  }
}

async function limit(request, db, kind, now) {
  const minute = Math.floor(now / MINUTE);
  const fingerprint = request.headers.get("CF-Connecting-IP") || "local";
  const key = await sha256([dailyKey(new Date(now)), kind, fingerprint].join("|"));
  const row = await db.prepare(
    "INSERT INTO request_limits (key, minute, count) VALUES (?, ?, 1) " +
    "ON CONFLICT(key, minute) DO UPDATE SET count = count + 1 RETURNING count",
  ).bind(key, minute).first();
  if (row.count === 1) {
    await db.batch([
      db.prepare("DELETE FROM request_limits WHERE minute < ?").bind(minute - 5),
      db.prepare("DELETE FROM challenges WHERE expires < ?").bind(now),
      db.prepare("DELETE FROM sessions WHERE expires < ?").bind(now),
    ]);
  }
  if (row.count > 15) throw new RequestError(429, "Too many requests. Try again in a minute.");
}

async function playerByHandle(db, handle) {
  return db.prepare("SELECT id, handle, credential_id, public_key, counter FROM players WHERE handle = ?")
    .bind(handle).first();
}

async function makeOptions(db, kind, body, rpID, now) {
  const handle = handleFrom(body.handle);
  const found = await playerByHandle(db, handle);
  if (kind === "register" && found) throw new RequestError(409, "That display name already exists. Sign in or choose another.");
  if (kind === "login" && !found) throw new RequestError(404, "This display name has no passkey on Rational Route.");
  const id = found?.id || crypto.randomUUID();
  const options = kind === "register"
    ? await generateRegistrationOptions({
        rpName: "Rational Route",
        rpID,
        userName: handle,
        userID: new TextEncoder().encode(id),
        attestationType: "none",
        authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
      })
    : await generateAuthenticationOptions({
        rpID,
        allowCredentials: [{ id: found.credential_id }],
        userVerification: "required",
      });
  const flow = crypto.randomUUID();
  await db.prepare(
    "INSERT INTO challenges (flow, kind, handle, player_id, challenge, expires) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(flow, kind, handle, id, options.challenge, now + 5 * MINUTE).run();
  return { flow, options };
}

async function finishPasskey(db, kind, body, appOrigin, rpID, now) {
  if (typeof body.flow !== "string" || body.flow.length > 64 || !body.response || typeof body.response !== "object") {
    throw new RequestError(400, "The passkey request is incomplete.");
  }
  const flow = await db.prepare(
    "DELETE FROM challenges WHERE flow = ? AND kind = ? AND expires >= ? RETURNING handle, player_id, challenge",
  ).bind(body.flow, kind, now).first();
  if (!flow) throw new RequestError(410, "This passkey request expired. Please try again.");
  const params = {
    response: body.response, expectedOrigin: appOrigin, expectedRPID: rpID,
    expectedChallenge: flow.challenge, requireUserVerification: true,
  };
  if (kind === "register") {
    const result = await verifyRegistrationResponse(params).catch(() => null);
    const credential = result?.registrationInfo?.credential;
    if (!result?.verified || !credential) throw new RequestError(400, "The passkey could not be verified.");
    const inserted = await db.prepare(
      "INSERT INTO players (id, handle, credential_id, public_key, counter) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT DO NOTHING RETURNING id",
    ).bind(flow.player_id, flow.handle, credential.id, encode(credential.publicKey), credential.counter).first();
    if (!inserted) throw new RequestError(409, "That display name or passkey is already registered.");
  } else {
    const player = await playerByHandle(db, flow.handle);
    if (!player || player.id !== flow.player_id) throw new RequestError(401, "This passkey could not be found.");
    const credential = {
      id: player.credential_id,
      publicKey: new Uint8Array(Buffer.from(player.public_key, "base64url")),
      counter: player.counter,
    };
    const result = await verifyAuthenticationResponse({ ...params, credential }).catch(() => null);
    if (!result?.verified) throw new RequestError(401, "The passkey could not be verified.");
    const changed = await db.prepare(
      "UPDATE players SET counter = ? WHERE id = ? AND counter = ? RETURNING id",
    ).bind(result.authenticationInfo.newCounter, player.id, player.counter).first();
    if (!changed) throw new RequestError(409, "Start a fresh sign-in request.");
  }
  const token = encode(crypto.getRandomValues(new Uint8Array(32)));
  await db.prepare("INSERT INTO sessions (token_hash, player_id, expires) VALUES (?, ?, ?)")
    .bind(await sha256(token), flow.player_id, now + DAY).run();
  return { token, profile: await profile(db, flow.player_id, flow.handle, now) };
}

async function signedIn(request, db, now) {
  const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!token) throw new RequestError(401, "Sign in to play a ranked run.");
  const hash = await sha256(token);
  const user = await db.prepare(
    "SELECT players.id, players.handle FROM sessions JOIN players ON players.id = sessions.player_id " +
    "WHERE sessions.token_hash = ? AND sessions.expires > ?",
  ).bind(hash, now).first();
  if (!user) throw new RequestError(401, "Your session expired. Sign in again.");
  return { ...user, hash };
}

async function profile(db, id, handle, now) {
  const day = dailyKey(new Date(now));
  const attempt = await db.prepare("SELECT started, finished, moves FROM attempts WHERE day = ? AND player_id = ?")
    .bind(day, id).first();
  return { handle, day, attempt };
}

async function leaderboard(db, day) {
  const rows = await db.prepare(
    "SELECT RANK() OVER (ORDER BY (finished - started), moves) AS rank, players.handle, moves, " +
    "(finished - started) AS elapsed FROM attempts JOIN players ON players.id = attempts.player_id " +
    "WHERE day = ? AND finished IS NOT NULL ORDER BY elapsed, moves, players.handle LIMIT 25",
  ).bind(day).all();
  return { day, rows: rows.results };
}

async function attempt(request, db, user, now, action) {
  const today = dailyKey(new Date(now));
  const body = await readJson(request);
  if (body.day !== today) throw new RequestError(409, "The daily puzzle has changed. Select today’s board.");
  if (action === "start") {
    await db.prepare("INSERT INTO attempts (day, player_id, started) VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
      .bind(today, user.id, now).run();
  } else {
    if (!validPath(body.path)) throw new RequestError(422, "Submit a valid solved route.");
    const puzzle = createPuzzle("daily:" + today);
    const route = routeState(puzzle, body.path);
    if (route.phase !== "solved") throw new RequestError(422, "This route does not reach the target.");
    const updated = await db.prepare(
      "UPDATE attempts SET finished = MAX(started, ?), moves = ? WHERE day = ? AND player_id = ? " +
      "AND finished IS NULL RETURNING moves",
    ).bind(now, route.moves, today, user.id).first();
    if (!updated) {
      const existing = await profile(db, user.id, user.handle, now);
      if (existing.attempt?.finished != null) return existing;
      throw new RequestError(409, "Start a ranked run before submitting a result.");
    }
  }
  return profile(db, user.id, user.handle, now);
}

function selectedDay(raw, today) {
  if (raw === null) return today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || raw > today) throw new RequestError(400, "Choose a valid puzzle date.");
  const date = new Date(raw + "T00:00:00Z");
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== raw) {
    throw new RequestError(400, "Choose a valid puzzle date.");
  }
  return raw;
}

async function route(request, env, url) {
  const method = request.method;
  const now = Date.now();
  const db = env.DB;
  if (method === "GET" && url.pathname === "/api/health") return { ready: true };
  if (method === "GET" && url.pathname === "/api/leaderboard") {
    return leaderboard(db, selectedDay(url.searchParams.get("day"), dailyKey(new Date(now))));
  }
  const passkey = url.pathname.match(/^\/api\/(register|login)\/(options|verify)$/);
  if (method === "POST" && passkey) {
    const [, kind, operation] = passkey;
    await limit(request, db, kind + operation, now);
    const body = await readJson(request);
    const rpID = new URL(env.APP_ORIGIN).hostname;
    return operation === "options"
      ? makeOptions(db, kind, body, rpID, now)
      : finishPasskey(db, kind, body, env.APP_ORIGIN, rpID, now);
  }
  if (method === "GET" && url.pathname === "/api/me") {
    const user = await signedIn(request, db, now);
    return profile(db, user.id, user.handle, now);
  }
  if (method === "POST" && url.pathname === "/api/logout") {
    const user = await signedIn(request, db, now);
    await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(user.hash).run();
    return { signedOut: true };
  }
  const action = url.pathname.match(/^\/api\/attempt\/(start|finish)$/);
  if (method === "POST" && action) {
    return attempt(request, db, await signedIn(request, db, now), now, action[1]);
  }
  throw new RequestError(404, "This endpoint was not found.");
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin", "X-Content-Type-Options": "nosniff" });
    if (origin === env.APP_ORIGIN) headers.set("Access-Control-Allow-Origin", origin);
    try {
      if (origin && origin !== env.APP_ORIGIN || request.method === "POST" && !origin) {
        throw new RequestError(403, "Open Rational Route to use these account features.");
      }
      if (request.method === "OPTIONS") {
        headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
        return new Response(null, { status: 204, headers });
      }
      return Response.json(await route(request, env, new URL(request.url)), { headers });
    } catch (error) {
      if (error instanceof RequestError) return Response.json({ error: error.message }, { status: error.status, headers });
      console.error("Rational Route API failed", error?.name);
      return Response.json({ error: "The service is temporarily unavailable." }, { status: 500, headers });
    }
  },
};
