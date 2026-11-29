export const WIDTH = 4;
export const START = 0;
export const FINISH = WIDTH * WIDTH - 1;
export const MOVE_LIMIT = 8;

function gcd(left, right) {
  left = left < 0n ? -left : left;
  while (right !== 0n) {
    [left, right] = [right, left % right];
  }
  return left;
}

export function fraction(numerator, denominator = 1) {
  let top = BigInt(numerator);
  let bottom = BigInt(denominator);
  if (bottom === 0n) throw new RangeError("A fraction needs a nonzero denominator.");
  if (bottom < 0n) [top, bottom] = [-top, -bottom];
  const divisor = gcd(top, bottom);
  return [top / divisor, bottom / divisor];
}

export function fractionText([top, bottom]) {
  return bottom === 1n ? String(top) : [top, bottom].join("/");
}

export function applyOperation([top, bottom], [operator, rightTop, rightBottom]) {
  const a = BigInt(rightTop);
  const b = BigInt(rightBottom);
  switch (operator) {
    case "+": return fraction(top * b + bottom * a, bottom * b);
    case "-": return fraction(top * b - bottom * a, bottom * b);
    case "*": return fraction(top * a, bottom * b);
    case "/": return fraction(top * b, bottom * a);
    default: throw new RangeError("Unknown tile operation.");
  }
}

const neighbors = Array.from({ length: FINISH + 1 }, (_, tile) => {
  const row = Math.floor(tile / WIDTH);
  const column = tile % WIDTH;
  return [
    column > 0 ? tile - 1 : null,
    column + 1 < WIDTH ? tile + 1 : null,
    row > 0 ? tile - WIDTH : null,
    row + 1 < WIDTH ? tile + WIDTH : null,
  ].filter((neighbor) => neighbor !== null);
});

function collectRoutes() {
  const routes = [];
  function visit(path) {
    const tile = path.at(-1);
    if (tile === FINISH) {
      routes.push(path);
      return;
    }
    const distance = 2 * (WIDTH - 1) - Math.floor(tile / WIDTH) - (tile % WIDTH);
    if (path.length - 1 + distance > MOVE_LIMIT) return;
    for (const next of neighbors[tile]) {
      if (!path.includes(next)) visit([...path, next]);
    }
  }
  visit([START]);
  return routes;
}

const routes = collectRoutes();
const tileBank = [
  ["+", 1, 1], ["+", 1, 2], ["+", 1, 3], ["+", 2, 3], ["+", 3, 2],
  ["-", 1, 1], ["-", 1, 2], ["-", 1, 3], ["-", 2, 3],
  ["*", 2, 1], ["*", 3, 1], ["*", 3, 2], ["/", 2, 1], ["/", 3, 1],
];

function seededRandom(key) {
  let hash = 2166136261;
  for (const character of key) {
    hash = Math.imul(hash ^ character.codePointAt(0), 16777619) >>> 0;
  }
  return () => {
    hash = (hash + 0x6d2b79f5) >>> 0;
    let state = Math.imul(hash ^ (hash >>> 15), hash | 1);
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
    return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
  };
}

export function routeValue(puzzle, path) {
  return path.slice(1).reduce((value, tile) => (
    tile === FINISH ? value : applyOperation(value, puzzle.tiles[tile])
  ), puzzle.start);
}

function uniqueTargets(puzzle) {
  const values = new Map();
  for (const path of routes) {
    const target = routeValue(puzzle, path);
    const [top, bottom] = target;
    if (top <= 0n || top > 80n || bottom > 24n) continue;
    const key = fractionText(target);
    values.set(key, values.has(key) ? null : { target, moves: path.length - 1 });
  }
  return [...values.values()].filter(Boolean);
}

export function createPuzzle(key) {
  const random = seededRandom("rational-route:v1:" + key);
  const preferredMoves = random() < 0.4 ? MOVE_LIMIT : 2 * (WIDTH - 1);
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const start = fraction(1 + Math.floor(random() * 3));
    const tiles = Array.from({ length: FINISH + 1 }, (_, tile) => (
      tile === START || tile === FINISH ? null : [...tileBank[Math.floor(random() * tileBank.length)]]
    ));
    const puzzle = { start, tiles };
    const available = uniqueTargets(puzzle);
    const preferred = available.filter(({ moves }) => moves === preferredMoves);
    const choices = preferred.length || attempt < 6 ? preferred : available;
    if (choices.length) {
      return { ...puzzle, target: choices[Math.floor(random() * choices.length)].target };
    }
  }
  throw new Error("Could not create a solvable board.");
}

export function canStep(path, next) {
  const last = path.at(-1);
  return path.length <= MOVE_LIMIT && last !== FINISH &&
    Boolean(neighbors[last]?.includes(next)) && !path.includes(next);
}

export function validPath(path) {
  if (!Array.isArray(path) || path[0] !== START || path.length > MOVE_LIMIT + 1) return false;
  return path.slice(1).every((tile, index) => canStep(path.slice(0, index + 1), tile));
}

export function routeState(puzzle, path) {
  const moves = path.length - 1;
  const value = routeValue(puzzle, path);
  const last = path.at(-1);
  let phase = "playing";
  if (last === FINISH) {
    phase = fractionText(value) === fractionText(puzzle.target) ? "solved" : "mismatch";
  } else if (!neighbors[last].some((next) => canStep(path, next))) {
    phase = "blocked";
  }
  return { value, moves, phase };
}

export function winningRoutes(puzzle, path = [START]) {
  const target = fractionText(puzzle.target);
  return routes.filter((candidate) => (
    path.every((tile, index) => candidate[index] === tile)
    && fractionText(routeValue(puzzle, candidate)) === target
  )).map((route) => [...route]);
}

const dubaiCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dubai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function dailyKey(now = new Date()) {
  const parts = Object.fromEntries(dubaiCalendar.formatToParts(now).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join("-");
}

export function recentDailyKeys(today) {
  const day = new Date(today + "T00:00:00Z");
  return Array.from({ length: 7 }, (_, offset) => {
    if (offset) day.setUTCDate(day.getUTCDate() - 1);
    return day.toISOString().slice(0, 10);
  });
}

function validDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "")) return false;
  const date = new Date(day + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === day;
}

export function challengeFromSearch(search, today) {
  const params = new URLSearchParams(search);
  const practice = params.get("practice");
  if (/^[a-z0-9]{1,8}$/i.test(practice ?? "")) return { mode: "practice", key: practice.toLowerCase() };
  const date = params.get("date");
  return { mode: "daily", key: validDay(date) && date <= today ? date : today };
}

export function challengeUrl(href, challenge) {
  const url = new URL(href);
  url.search = "";
  url.hash = "";
  url.searchParams.set(challenge.mode === "daily" ? "date" : "practice", challenge.key);
  return url;
}

export function currentStreak(solvedDates, today) {
  const solved = new Set(solvedDates);
  const day = new Date(today + "T00:00:00Z");
  if (!solved.has(today)) day.setUTCDate(day.getUTCDate() - 1);
  let streak = 0;
  while (solved.has(day.toISOString().slice(0, 10))) {
    streak += 1;
    day.setUTCDate(day.getUTCDate() - 1);
  }
  return streak;
}
