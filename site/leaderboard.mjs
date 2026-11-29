import { dailyKey } from "./engine.mjs";
import { ACCOUNT_API } from "./leaderboard-config.mjs";

const SESSION = "rational-route-session";
const $ = (id) => document.getElementById(id);

function storageRead() {
  try { return sessionStorage.getItem(SESSION) || ""; }
  catch { return ""; }
}

function storageWrite(value) {
  try {
    if (value) sessionStorage.setItem(SESSION, value);
    else sessionStorage.removeItem(SESSION);
  } catch { /* The current tab can still play. */ }
}

function duration(value) {
  const seconds = Number(value) / 1000;
  if (seconds < 60) return seconds.toFixed(1) + " s";
  return Math.floor(seconds / 60) + "m " + (seconds % 60).toFixed(1) + "s";
}

export function mountLeaderboard() {
  const api = ACCOUNT_API || (location.hostname === "localhost" ? "http://localhost:8787" : "");
  if (!api) return { update() {} };
  $("leaderboard-panel").hidden = false;
  const dialog = $("standings");
  let token = storageRead();
  let profile = null;
  let puzzle = null;
  let busy = false;
  let triedFinish = "";
  let standingsRequest = 0;

  async function request(endpoint, method = "GET", body = null) {
    const headers = new Headers();
    if (body) headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", "Bearer " + token);
    let response;
    try {
      response = await fetch(api + "/api/" + endpoint, {
        method, headers, body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(8_000), cache: "no-store",
      });
    } catch {
      throw new Error("The leaderboard could not connect. Try again in a moment.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && token) {
        token = "";
        storageWrite("");
        profile = null;
      }
      throw new Error(data.error || "Rational Route could not complete this request.");
    }
    return data;
  }

  const date = () => puzzle?.mode === "daily" ? puzzle.day : dailyKey();
  const ranked = () => puzzle?.mode === "daily" && puzzle.day === dailyKey() && profile?.day === puzzle.day;

  function render() {
    const attempt = ranked() ? profile.attempt : null;
    $("standings-form").hidden = Boolean(profile);
    $("standings-signed-in").hidden = !profile;
    $("standings-player").textContent = profile ? "Playing as " + profile.handle : "";
    $("leaderboard-start").hidden = !ranked() || Boolean(attempt);
    $("leaderboard-start").disabled = busy || puzzle?.path.length !== 1;
    $("leaderboard-submit").hidden = !attempt || attempt.finished != null || puzzle?.phase !== "solved";
    $("leaderboard-submit").disabled = busy;
    for (const button of $("standings-form").querySelectorAll("button")) button.disabled = busy;

    if (!profile) {
      $("ranked-description").textContent = "View standings as a guest or sign in with a passkey to rank your time.";
    } else if (!ranked()) {
      $("ranked-description").textContent = "Ranked runs are available on today’s board.";
    } else if (attempt?.finished != null) {
      $("ranked-description").textContent = "Ranked result saved in " + duration(attempt.finished - attempt.started) + ".";
    } else if (attempt) {
      $("ranked-description").textContent = "Ranked clock running. Solve the board to record your time.";
    } else {
      $("ranked-description").textContent = puzzle?.path.length === 1
        ? "One ranked run each day. Your display name and time will be public."
        : "Reset the board before starting today’s ranked run.";
    }
  }

  function message(value) {
    $("standings-status").textContent = value;
    $("leaderboard-status").textContent = value;
  }

  async function run(work) {
    if (busy) return;
    busy = true;
    render();
    try {
      await work();
    } catch (error) {
      message(error?.name === "NotAllowedError" || error?.name === "AbortError"
        ? "The passkey request was cancelled or timed out. Try again."
        : error.message);
    } finally {
      busy = false;
      render();
    }
  }

  async function refresh() {
    const current = ++standingsRequest;
    $("standings-date").textContent = date();
    const body = $("standings-rows");
    if (body.dataset.day !== date()) body.replaceChildren();
    body.dataset.day = date();
    $("standings-empty").textContent = "Loading standings…";
    try {
      const result = await request("leaderboard?day=" + encodeURIComponent(date()));
      if (current !== standingsRequest || !dialog.open) return;
      body.replaceChildren();
      for (const row of result.rows) {
        const tr = document.createElement("tr");
        for (const entry of [row.rank, row.handle, duration(row.elapsed), row.moves]) {
          const cell = document.createElement("td");
          cell.textContent = String(entry);
          tr.append(cell);
        }
        body.append(tr);
      }
      $("standings-empty").textContent = result.rows.length ? "" : "No ranked results for this date yet.";
    } catch (error) {
      if (current === standingsRequest) $("standings-empty").textContent = error.message;
    }
  }

  async function passkey(kind) {
    const credential = globalThis.PublicKeyCredential;
    if (!credential?.parseCreationOptionsFromJSON || !credential.parseRequestOptionsFromJSON) {
      throw new Error("Passkeys need a current browser and a secure connection.");
    }
    const handle = $("standings-handle").value.trim();
    const { flow, options } = await request(kind + "/options", "POST", { handle });
    const reply = kind === "register"
      ? await navigator.credentials.create({ publicKey: credential.parseCreationOptionsFromJSON(options) })
      : await navigator.credentials.get({ publicKey: credential.parseRequestOptionsFromJSON(options) });
    if (!reply || typeof reply.toJSON !== "function") throw new Error("The passkey request did not complete.");
    const account = await request(kind + "/verify", "POST", { flow, response: reply.toJSON() });
    token = account.token;
    storageWrite(token);
    profile = account.profile;
    message("Signed in as " + profile.handle + ".");
  }

  async function submit() {
    const state = puzzle;
    await run(async () => {
      profile = await request("attempt/finish", "POST", { day: state.day, path: state.path });
      message("Ranked result saved.");
      if (dialog.open) await refresh();
    });
  }

  $("open-standings").addEventListener("click", () => {
    dialog.showModal();
    void refresh();
  });
  $("standings-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const kind = event.submitter?.value === "register" ? "register" : "login";
    void run(() => passkey(kind));
  });
  $("standings-out").addEventListener("click", () => void run(async () => {
    try { await request("logout", "POST"); }
    finally {
      token = "";
      storageWrite("");
      profile = null;
      message("Signed out.");
    }
  }));
  $("leaderboard-start").addEventListener("click", () => {
    if (!ranked() || puzzle.path.length !== 1) return;
    const state = puzzle;
    void run(async () => {
      profile = await request("attempt/start", "POST", { day: state.day });
      message(profile.attempt?.finished != null ? "Today’s ranked result is already saved." : "Ranked clock started.");
    });
  });
  $("leaderboard-submit").addEventListener("click", () => {
    if (ranked() && puzzle.phase === "solved") void submit();
  });
  if (token) void run(async () => { profile = await request("me"); });
  render();
  return {
    update(challenge, path, phase) {
      const previous = date();
      puzzle = { mode: challenge.mode, day: challenge.key, path: [...path], phase };
      render();
      if (previous !== date() && dialog.open) void refresh();
      if (ranked() && profile.attempt && profile.attempt.finished == null && phase === "solved"
        && triedFinish !== puzzle.day && !busy) {
        triedFinish = puzzle.day;
        void submit();
      }
    },
  };
}
