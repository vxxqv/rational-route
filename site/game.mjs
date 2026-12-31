import {
  FINISH, MOVE_LIMIT, START, WIDTH, canStep, challengeFromSearch, createPuzzle,
  challengeUrl, currentStreak, dailyKey, fractionText, recentDailyKeys, routeState, validPath, winningRoutes,
} from "./engine.mjs";
import { mountLeaderboard } from "./leaderboard.mjs";

const $ = (id) => document.getElementById(id);
const leaderboard = mountLeaderboard();
const board = $("board");
const status = $("status");
const help = $("help");
const archive = $("archive");
const archiveDate = $("archive-date");
const storeKey = "rational-route:v1";
const symbols = { "+": "+", "-": "−", "*": "×", "/": "÷" };
const operationWords = { "+": "add", "-": "subtract", "*": "multiply by", "/": "divide by" };
const dateLabel = new Intl.DateTimeFormat("en", {
  timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric",
});

function readProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey));
    if (saved && Array.isArray(saved.solved) && saved.routes && typeof saved.routes === "object") {
      return { solved: new Set(saved.solved), routes: new Map(Object.entries(saved.routes)) };
    }
  } catch {
    // Private browsing can disable storage. The same session stays playable.
  }
  return { solved: new Set(), routes: new Map() };
}

const progress = readProgress();
let challenge, puzzle, path, hints, hintedTile;

const cells = Array.from({ length: FINISH + 1 }, (_, tile) => {
  const cell = document.createElement("button");
  cell.type = "button";
  cell.addEventListener("click", () => step(tile));
  board.append(cell);
  return cell;
});

const meter = Array.from({ length: MOVE_LIMIT }, () => {
  const segment = document.createElement("span");
  $("meter").append(segment);
  return segment;
});

function challengeId() {
  return `${challenge.mode}:${challenge.key}`;
}

function saveProgress() {
  const id = challengeId();
  progress.routes.delete(id);
  progress.routes.set(id, { path: [...path], hints, hintedTile });
  if (progress.routes.size > 64) progress.routes.delete(progress.routes.keys().next().value);
  if (challenge.mode === "daily" && routeState(puzzle, path).phase === "solved") {
    progress.solved.add(challenge.key);
  }
  try {
    localStorage.setItem(storeKey, JSON.stringify({
      routes: Object.fromEntries(progress.routes), solved: [...progress.solved],
    }));
  } catch {
    // Play can continue if storage is full or unavailable.
  }
}

function urlFor(challenge) {
  return challengeUrl(window.location.href, challenge);
}

function openChallenge(next, updateUrl = true) {
  challenge = next;
  puzzle = createPuzzle(challengeId());
  const saved = progress.routes.get(challengeId());
  path = validPath(saved?.path) ? [...saved.path] : [START];
  hints = Number.isSafeInteger(saved?.hints) && saved.hints >= 0 ? saved.hints : 0;
  hintedTile = saved && canStep(path, saved.hintedTile) ? saved.hintedTile : null;
  if (updateUrl) history.replaceState(null, "", urlFor(challenge));

  const daily = challenge.mode === "daily";
  const today = daily && challenge.key === dailyKey();
  $("challenge").textContent = daily
    ? `${today ? "Daily puzzle" : "Archive puzzle"} · ${dateLabel.format(new Date(`${challenge.key}T00:00:00Z`))}`
    : `Practice · ${challenge.key.toUpperCase()}`;
  $("daily").setAttribute("aria-pressed", String(today));
  $("practice").setAttribute("aria-pressed", String(!daily));
  $("swap").hidden = today;
  $("swap").textContent = daily ? "Play today" : "New practice board";
  $("target").textContent = fractionText(puzzle.target);

  for (const [tile, cell] of cells.entries()) {
    const value = document.createElement("span");
    if (tile === START || tile === FINISH) {
      const label = document.createElement("span");
      label.className = "tile-label";
      label.textContent = tile === START ? "Start" : "Finish";
      value.textContent = fractionText(tile === START ? puzzle.start : puzzle.target);
      cell.replaceChildren(label, value);
    } else {
      const [operator, top, bottom] = puzzle.tiles[tile];
      value.textContent = `${symbols[operator]}${bottom === 1 ? top : `${top}/${bottom}`}`;
      cell.replaceChildren(value);
    }
  }
  render();
}

function render(message) {
  const { value, moves, phase } = routeState(puzzle, path);
  const current = path.at(-1);
  const shownValue = fractionText(value);
  for (const [tile, cell] of cells.entries()) {
    const index = path.indexOf(tile);
    const available = canStep(path, tile);
    const next = index >= 0 ? path[index + 1] : undefined;
    cell.className = "cell";
    if (tile === FINISH) cell.classList.add("route-end");
    if (index >= 0) cell.classList.add("visited");
    if (available) cell.classList.add("available");
    if (tile === hintedTile) cell.classList.add("hinted");
    if (tile === current) cell.classList.add("current");
    if (tile === FINISH && tile === current) cell.classList.add(`finish-${phase}`);
    if (next !== undefined) {
      const direction = { [-WIDTH]: "up", [-1]: "left", [1]: "right", [WIDTH]: "down" }[next - tile];
      cell.classList.add(`trail-${direction}`);
    }
    cell.tabIndex = available ? 0 : -1;
    cell.setAttribute("aria-disabled", String(!available));
    const [operator, top, bottom] = puzzle.tiles[tile] ?? [];
    const instruction = tile === START ? `start at ${fractionText(puzzle.start)}`
      : tile === FINISH ? `finish at target ${fractionText(puzzle.target)}`
        : `${operationWords[operator]} ${bottom === 1 ? top : `${top}/${bottom}`}`;
    const position = `row ${Math.floor(tile / WIDTH) + 1}, column ${tile % WIDTH + 1}`;
    const state = tile === current ? ", current tile" : index >= 0 ? ", visited" : "";
    const hint = tile === hintedTile ? ", suggested move" : "";
    cell.setAttribute("aria-label", `${instruction}, ${position}${state}${hint}`);
  }

  $("value").textContent = shownValue;
  $("moves").textContent = `${moves} / ${MOVE_LIMIT}`;
  meter.forEach((segment, index) => segment.classList.toggle("used", index < moves));
  $("undo").disabled = moves === 0;
  $("reset").disabled = moves === 0 && hints === 0;
  $("hint").disabled = phase !== "playing";
  $("share").hidden = phase !== "solved";
  $("link-fallback").hidden = true;
  $("share-fallback").hidden = true;
  const streak = currentStreak(progress.solved, dailyKey());
  $("streak").textContent = `Daily streak · ${streak} ${streak === 1 ? "day" : "days"}`;
  status.className = `status ${phase}`;
  status.textContent = message ?? {
    playing: moves ? `Current value is ${shownValue}. Choose a neighboring tile.` : "Choose a tile next to Start.",
    solved: `Target reached in ${moves} moves!`,
    mismatch: `You finished at ${shownValue}. Undo to try another route.`,
    blocked: `No moves left on this route. Undo to try another tile.`,
  }[phase];
  leaderboard.update(challenge, path, phase);
}

function step(tile, focus = false) {
  if (!canStep(path, tile)) return;
  path.push(tile);
  hintedTile = null;
  saveProgress();
  render();
  if (focus) cells[tile].focus();
}

function undo(focus = false) {
  if (path.length === 1) return;
  path.pop();
  hintedTile = null;
  saveProgress();
  render("Last move undone.");
  if (focus) cells[path.at(-1)].focus();
}

function practice() {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
  openChallenge({ mode: "practice", key: seed });
}

function openArchiveDay(day) {
  archive.close();
  openChallenge({ mode: "daily", key: day });
  board.focus();
}

$("archive-open").addEventListener("click", () => {
  const today = dailyKey();
  archiveDate.max = today;
  archiveDate.value = challenge.mode === "daily" ? challenge.key : today;
  const rows = recentDailyKeys(today).map((day) => {
    const row = document.createElement("li");
    const button = document.createElement("button");
    const date = document.createElement("time");
    const state = document.createElement("span");
    button.type = "button";
    date.dateTime = day;
    date.textContent = dateLabel.format(new Date(day + "T00:00:00Z"));
    if (day === today) date.textContent += " · Today";
    if (challenge.mode === "daily" && day === challenge.key) button.setAttribute("aria-current", "date");
    if (progress.solved.has(day)) state.textContent = "Solved";
    else if (progress.routes.get("daily:" + day)?.path?.length > 1) state.textContent = "In progress";
    button.append(date, state);
    button.addEventListener("click", () => openArchiveDay(day));
    row.append(button);
    return row;
  });
  $("archive-list").replaceChildren(...rows);
  archive.showModal();
});

$("archive-jump").addEventListener("submit", (event) => {
  event.preventDefault();
  archiveDate.max = dailyKey();
  if (archiveDate.reportValidity()) openArchiveDay(archiveDate.value);
});

$("daily").addEventListener("click", () => openChallenge({ mode: "daily", key: dailyKey() }));
$("practice").addEventListener("click", () => {
  if (challenge.mode !== "practice") practice();
});
$("swap").addEventListener("click", () => {
  if (challenge.mode === "practice") practice();
  else $("daily").click();
  cells[path.at(-1)].focus();
});
$("rules").addEventListener("click", () => help.showModal());
$("undo").addEventListener("click", () => undo(true));
$("reset").addEventListener("click", () => {
  path = [START];
  hints = 0;
  hintedTile = null;
  saveProgress();
  render("Route reset. Choose a tile next to Start.");
  cells[START].focus();
});
$("hint").addEventListener("click", () => {
  const next = winningRoutes(puzzle, path)[0]?.[path.length];
  if (next === undefined) {
    render("This route can't reach the target. Undo a move and try again.");
    return;
  }
  if (next !== hintedTile) {
    hints += 1;
    hintedTile = next;
    saveProgress();
  }
  const row = Math.floor(next / WIDTH) + 1;
  render(`Try the highlighted tile in row ${row}, column ${next % WIDTH + 1}.`);
});

$("copy-link").addEventListener("click", async () => {
  const link = String(urlFor(challenge));
  const id = challengeId();
  try {
    await navigator.clipboard.writeText(link);
    if (id === challengeId()) render("Puzzle link copied.");
  } catch {
    if (id !== challengeId()) return;
    $("link-text").value = link;
    $("link-fallback").hidden = false;
    $("link-text").focus();
    $("link-text").select();
  }
});

$("share").addEventListener("click", async () => {
  const result = `Rational Route · ${challenge.key}\nSolved in ${path.length - 1}/${MOVE_LIMIT} moves · ${hints} ${hints === 1 ? "hint" : "hints"}\n${urlFor(challenge)}`;
  const id = challengeId();
  try {
    await navigator.clipboard.writeText(result);
    if (id === challengeId()) render("Result copied. The route stays a surprise.");
  } catch {
    if (id !== challengeId()) return;
    $("share-text").value = result;
    $("share-fallback").hidden = false;
    $("share-text").focus();
    $("share-text").select();
  }
});

board.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === "Backspace") {
    event.preventDefault();
    undo(true);
    return;
  }
  const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -WIDTH, ArrowDown: WIDTH }[event.key];
  if (offset === undefined) return;
  event.preventDefault();
  step(path.at(-1) + offset, true);
});

openChallenge(challengeFromSearch(window.location.search, dailyKey()), false);
