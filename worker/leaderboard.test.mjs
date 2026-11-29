import { test } from "node:test";
import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "./index.mjs";
import { createPuzzle, dailyKey, winningRoutes } from "../site/engine.mjs";

const origin = "http://localhost:4173";
const today = dailyKey();
const token = "a".repeat(43);

async function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec(readFileSync(new URL("./migrations/0001_accounts.sql", import.meta.url), "utf8"));
  database.prepare("INSERT INTO players VALUES (?, ?, ?, ?, ?)").run("p-1", "tester", "test-credential", "test-key", 0);
  const sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  database.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(Buffer.from(sum).toString("hex"), "p-1", Date.now() + 60000);
  function prepare(sql) {
    const statement = database.prepare(sql);
    return {
      bind(...params) {
        return {
          first: async () => statement.get(...params) || null,
          run: async () => statement.run(...params),
          all: async () => ({ results: statement.all(...params) }),
        };
      },
    };
  }
  const env = { APP_ORIGIN: origin, DB: { prepare, batch: (operations) => Promise.all(operations.map(op => op.run())) } };
  async function call(path, { method = "GET", data, authorization, source = origin } = {}) {
    const headers = new Headers({ Origin: source });
    if (authorization) headers.set("Authorization", "Bearer " + authorization);
    if (data) headers.set("Content-Type", "application/json");
    const reply = await worker.fetch(
      new Request("https://app.example.test/api/" + path, { method, headers, body: data ? JSON.stringify(data) : undefined }),
      env,
    );
    return { status: reply.status, data: await reply.json(), headers: reply.headers };
  }
  return { call, database };
}

test("reading standings leaves guests unsigned and rejects untrusted write origins", async () => {
  const { call, database } = await fixture();
  try {
    const initial = await call("leaderboard");
    assert.equal(initial.status, 200);
    assert.deepEqual(initial.data, { day: today, rows: [] });
    assert.equal(initial.headers.get("Access-Control-Allow-Origin"), origin);
    assert.equal((await call("me")).status, 401);
    assert.equal((await call("attempt/start", {
      method: "POST", source: "https://unrelated.example.test", data: { day: today }, authorization: token,
    })).status, 403);
  } finally { database.close(); }
});

test("a day's attempt is timed on the server and records one validated solution", async () => {
  const { call, database } = await fixture();
  const options = { method: "POST", authorization: token };
  try {
    const path = winningRoutes(createPuzzle("daily:" + today))[0];
    assert.equal((await call("attempt/finish", { ...options, data: { day: today, path } })).status, 409);
    const start = await call("attempt/start", { ...options, data: { day: today } });
    assert.equal(start.status, 200);
    const resumed = await call("attempt/start", { ...options, data: { day: today } });
    assert.equal(resumed.data.attempt.started, start.data.attempt.started);
    assert.equal((await call("attempt/finish", { ...options, data: { day: today, path: [0] } })).status, 422);
    const finish = await call("attempt/finish", { ...options, data: { day: today, path, elapsed: -100 } });
    assert.equal(finish.status, 200);
    assert.equal(finish.data.attempt.moves, path.length - 1);
    const duplicate = await call("attempt/finish", { ...options, data: { day: today, path } });
    assert.equal(duplicate.data.attempt.finished, finish.data.attempt.finished);
    const board = await call("leaderboard");
    assert.equal(board.data.rows.length, 1);
    assert.equal(board.data.rows[0].handle, "tester");
    assert.equal(board.data.rows[0].rank, 1);
    assert.equal(board.data.rows[0].elapsed, finish.data.attempt.finished - start.data.attempt.started);
    assert.equal((await call("leaderboard?day=2026-02-30")).status, 400);
    assert.equal((await call("logout", options)).status, 200);
    assert.equal((await call("me", { authorization: token })).status, 401);
  } finally { database.close(); }
});
