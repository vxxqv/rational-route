import assert from "node:assert/strict";
import test from "node:test";
import {
  START, FINISH, MOVE_LIMIT, applyOperation, canStep, challengeFromSearch, createPuzzle,
  challengeUrl, currentStreak, dailyKey, fraction, fractionText, recentDailyKeys, routeState, validPath,
  winningRoutes,
} from "../site/engine.mjs";

test("signed fractions are reduced and operations use exact arithmetic", () => {
  assert.deepEqual(fraction(6, -8), [-3n, 4n]);
  assert.deepEqual(fraction(0, 99), [0n, 1n]);
  assert.equal(fractionText(applyOperation(fraction(1, 3), ["+", 1, 6])), "1/2");
  assert.equal(fractionText(applyOperation(fraction(-9, 5), ["/", 3, 2])), "-6/5");
  assert.equal(fractionText(applyOperation(fraction(2, 3), ["*", 3, 2])), "1");
  assert.throws(() => fraction(1, 0), RangeError);
});

test("the board is deterministic and daily puzzles have exactly one solution", () => {
  assert.deepEqual(createPuzzle("daily:2026-11-29"), createPuzzle("daily:2026-11-29"));
  assert.notDeepEqual(createPuzzle("daily:2026-11-29"), createPuzzle("daily:2026-11-30"));
  const date = new Date("2026-01-01T00:00:00Z");
  const lengths = new Set();
  for (let index = 0; index < 365; index += 1) {
    const puzzle = createPuzzle("daily:" + date.toISOString().slice(0, 10));
    const solutions = winningRoutes(puzzle);
    assert.equal(solutions.length, 1, date.toISOString());
    const [path] = solutions;
    assert.ok(validPath(path));
    assert.equal(path.at(-1), FINISH);
    assert.equal(routeState(puzzle, path).phase, "solved");
    lengths.add(path.length - 1);
    date.setUTCDate(date.getUTCDate() + 1);
  }
  assert.deepEqual([...lengths].sort(), [6, 8]);
});

test("paths enforce adjacency, uniqueness, and the move limit", () => {
  assert.equal(canStep([START], 1), true);
  assert.equal(canStep([START], 4), true);
  assert.equal(canStep([START], 5), false);
  assert.equal(canStep([START, 1], START), false);
  assert.equal(canStep([START, 1, 2, 3, 7, 11, FINISH], 14), false);
  assert.equal(canStep([START, 1, 2, 3, 7, 6, 5, 4, 8], 9), false);
  assert.equal(validPath([0, 1, 0]), false);
  assert.equal(validPath([1]), false);
  assert.equal(validPath([0, 4, 8, 9, 5, 6, 10, 14, FINISH]), true);
  assert.equal(MOVE_LIMIT, 8);
});

test("an incorrect finish and an exhausted route have distinct states", () => {
  const puzzle = createPuzzle("practice:demo");
  const [winning] = winningRoutes(puzzle);
  const wrongGoal = [[0, 1, 2, 3, 7, 11, 15], [0, 4, 8, 12, 13, 14, 15]]
    .find((path) => path.join() !== winning.join());
  assert.equal(routeState(puzzle, wrongGoal).phase, "mismatch");
  assert.equal(routeState(puzzle, [0, 1, 2, 3, 7, 6, 5, 4, 8]).phase, "blocked");
  assert.equal(routeState(puzzle, winning.slice(0, -1)).phase, "playing");
});

test("hints extend the current solution path and respect a wrong turn", () => {
  const puzzle = createPuzzle("daily:2026-11-29");
  const [answer] = winningRoutes(puzzle);
  assert.deepEqual(winningRoutes(puzzle, answer.slice(0, 3)), [answer]);
  assert.deepEqual(winningRoutes(puzzle, [START, answer[1] === 1 ? 4 : 1]), []);
});

test("the daily board changes at Dubai midnight and share parameters are validated", () => {
  assert.equal(dailyKey(new Date("2026-11-28T19:59:59Z")), "2026-11-28");
  const today = dailyKey(new Date("2026-11-28T20:00:00Z"));
  assert.equal(today, "2026-11-29");
  assert.deepEqual(challengeFromSearch("?practice=Ab12", today), { mode: "practice", key: "ab12" });
  assert.deepEqual(challengeFromSearch("?date=2026-11-26", today), { mode: "daily", key: "2026-11-26" });
  assert.equal(challengeFromSearch("?date=2026-11-31", today).key, today);
  assert.equal(challengeFromSearch("?date=2026-12-01", today).key, today);
});

test("challenge links contain only the active daily date or practice seed", () => {
  assert.equal(
    challengeUrl(
      "https://example.test/puzzle/?practice=old&utm_source=newsletter#route",
      { mode: "daily", key: "2026-11-29" },
    ).href,
    "https://example.test/puzzle/?date=2026-11-29",
  );
  assert.equal(
    challengeUrl(
      "https://example.test/puzzle/?date=2026-11-29&answer=spoiler#finish",
      { mode: "practice", key: "ab12" },
    ).href,
    "https://example.test/puzzle/?practice=ab12",
  );
});

test("a daily streak survives until the next board is missed", () => {
  assert.equal(currentStreak(["2026-11-27", "2026-11-28"], "2026-11-29"), 2);
  assert.equal(currentStreak(["2026-11-27", "2026-11-28"], "2026-11-30"), 0);
  assert.equal(currentStreak(["2026-11-30", "2026-12-01"], "2026-12-01"), 2);
});

test("recent puzzles are listed newest first across leap dates and year boundaries", () => {
  assert.deepEqual(recentDailyKeys("2024-03-02"), [
    "2024-03-02", "2024-03-01", "2024-02-29", "2024-02-28", "2024-02-27", "2024-02-26", "2024-02-25",
  ]);
  assert.equal(recentDailyKeys("2026-01-01").at(-1), "2025-12-26");
});
