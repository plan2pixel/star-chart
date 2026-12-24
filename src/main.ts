import { CHARTS, STARTERS, type Chart } from "./charts";
import { cluesOf, clue, guideStars, toGrid } from "./solver";
import { isMuted, setMuted, sfx, unlockAudio } from "./sound";
import { store } from "./store";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ALL: Chart[] = [...STARTERS, ...CHARTS];

type Mark = 0 | 1 | 2; // 0 empty, 1 star, 2 gap
type Record_ = { time: number; stars: number };
type Progress = { id: string; marks: Mark[]; time: number; hints: number };

// ---------- State ----------
let chart: Chart = ALL[0];
let n = 5;
let solution: number[][] = [];
let rowClues: number[][] = [];
let colClues: number[][] = [];
let givens = new Set<number>();
let marks: Mark[] = [];
let hints = 0;
let elapsed = 0; // ms
let running = false;
let won = false;
let mode: 1 | 2 = 1;
let undoStack: { i: number; from: Mark }[][] = [];
let cursor = 0;
const records: Record<string, Record_> = store.get("records", {});

// ---------- Board DOM ----------
const board = $("board");
let cells: HTMLButtonElement[] = [];
let rowEls: HTMLElement[] = [];
let colEls: HTMLElement[] = [];

function layout() {
  const maxClues = Math.max(...rowClues.map((c) => c.length), ...colClues.map((c) => c.length));
  const wrap = $("board-wrap").getBoundingClientRect();
  const availW = Math.min(wrap.width, 560) - 12;
  const availH = wrap.height - 12;
  // Clue strips need room for the longest clue at roughly 0.62 cell per number.
  const clueUnits = Math.max(1.6, maxClues * 0.62 + 0.4);
  const cell = Math.floor(Math.max(16, Math.min(availW / (n + clueUnits), availH / (n + clueUnits), 52)));
  const clueSpace = Math.ceil(cell * clueUnits);
  board.style.setProperty("--n", String(n));
  board.style.setProperty("--cell", `${cell}px`);
  board.style.setProperty("--clue-w", `${clueSpace}px`);
  board.style.setProperty("--clue-h", `${clueSpace}px`);
}

function buildBoard() {
  board.innerHTML = "";
  board.classList.remove("won");
  const corner = document.createElement("div");
  corner.className = "corner";
  corner.textContent = n === 5 ? "5 × 5" : "10 × 10";
  board.appendChild(corner);
  colEls = colClues.map((c) => {
    const el = document.createElement("div");
    el.className = "clue col";
    el.innerHTML = c.map((v) => `<span>${v}</span>`).join("");
    board.appendChild(el);
    return el;
  });
  cells = [];
  rowEls = [];
  for (let r = 0; r < n; r++) {
    const rc = document.createElement("div");
    rc.className = "clue row";
    rc.innerHTML = rowClues[r].map((v) => `<span>${v}</span>`).join("");
    board.appendChild(rc);
    rowEls.push(rc);
    for (let c = 0; c < n; c++) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cell";
      if (c % 5 === 4 && c < n - 1) b.classList.add("b-r");
      if (r % 5 === 4 && r < n - 1) b.classList.add("b-b");
      b.dataset.i = String(r * n + c);
      b.tabIndex = -1;
      b.setAttribute("role", "gridcell");
      board.appendChild(b);
      cells.push(b);
    }
  }
  cells[0].tabIndex = 0;
  layout();
}

function paint(i: number) {
  const el = cells[i];
  el.classList.toggle("star", marks[i] === 1);
  el.classList.toggle("gap", marks[i] === 2);
  el.classList.toggle("given", givens.has(i));
  const r = Math.floor(i / n), c = i % n;
  el.setAttribute("aria-label", `Row ${r + 1}, column ${c + 1}: ${marks[i] === 1 ? "star" : marks[i] === 2 ? "gap" : "empty"}`);
}

function lineDone(kind: "row" | "col", k: number) {
  const line = Array.from({ length: n }, (_, j) => (marks[kind === "row" ? k * n + j : j * n + k] === 1 ? 1 : 0));
  const want = kind === "row" ? rowClues[k] : colClues[k];
  const got = clue(line);
  return got.length === want.length && got.every((v, j) => v === want[j]);
}

function refreshClues() {
  for (let k = 0; k < n; k++) {
    rowEls[k].classList.toggle("done", lineDone("row", k));
    colEls[k].classList.toggle("done", lineDone("col", k));
  }
}

function highlight(i: number | null) {
  const r = i === null ? -1 : Math.floor(i / n);
  const c = i === null ? -1 : i % n;
  cells.forEach((el, j) => el.classList.toggle("hl", Math.floor(j / n) === r || j % n === c));
  rowEls.forEach((el, k) => el.classList.toggle("focus", k === r));
  colEls.forEach((el, k) => el.classList.toggle("focus", k === c));
}

// ---------- Loading a chart ----------
function load(c: Chart, fresh = false) {
  chart = c;
  n = c.rows.length;
  solution = toGrid(c.rows);
  ({ rows: rowClues, cols: colClues } = cluesOf(solution));
  givens = new Set(guideStars(solution).map(([r, col]) => r * n + col));
  const saved = store.get<Progress | null>("progress", null);
  if (!fresh && saved && saved.id === c.id && saved.marks.length === n * n) {
    marks = saved.marks;
    elapsed = saved.time;
    hints = saved.hints;
  } else {
    marks = new Array(n * n).fill(0);
    elapsed = 0;
    hints = 0;
  }
  for (const g of givens) marks[g] = 1;
  undoStack = [];
  won = false;
  cursor = 0;
  buildBoard();
  for (let i = 0; i < n * n; i++) paint(i);
  refreshClues();
  const idx = ALL.indexOf(c);
  $("g-sub").textContent = idx < STARTERS.length ? `Practice ${idx + 1} of ${STARTERS.length}` : `Chart ${idx - STARTERS.length + 1} of ${CHARTS.length}`;
  updateTime();
  updateUndo();
  store.set("last", c.id);
  saveProgress();
}

function saveProgress() {
  if (won) return;
  store.set("progress", { id: chart.id, marks, time: elapsed, hints } satisfies Progress);
}

// ---------- Timer ----------
let lastTick = 0;
function fmt(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
function updateTime() { $("g-time").textContent = fmt(elapsed); }
function tick(t: number) {
  if (running && !won) {
    if (lastTick) elapsed += Math.min(t - lastTick, 250);
    updateTime();
  }
  lastTick = t;
  drawSky(t);
  requestAnimationFrame(tick);
}

// ---------- Editing ----------
function setMark(i: number, v: Mark, batch: { i: number; from: Mark }[]) {
  if (givens.has(i) || marks[i] === v) return false;
  batch.push({ i, from: marks[i] });
  marks[i] = v;
  paint(i);
  return true;
}

function afterChange(batch: { i: number; from: Mark }[]) {
  if (!batch.length) return;
  undoStack.push(batch);
  if (undoStack.length > 200) undoStack.shift();
  const before = new Set([...rowEls, ...colEls].filter((e) => e.classList.contains("done")));
  refreshClues();
  const newly = [...rowEls, ...colEls].some((e) => e.classList.contains("done") && !before.has(e));
  if (newly) sfx.line();
  updateUndo();
  saveProgress();
  checkWin();
}

function updateUndo() { $<HTMLButtonElement>("btn-undo").disabled = !undoStack.length || won; }

$("btn-undo").onclick = () => {
  const batch = undoStack.pop();
  if (!batch || won) return;
  for (const { i, from } of batch.reverse()) { marks[i] = from; paint(i); }
  sfx.undo();
  refreshClues();
  updateUndo();
  saveProgress();
};

$("btn-hint").onclick = () => {
  if (won || !running) return;
  // Fix a mistake first, then reveal a missing star.
  const sol = (i: number) => solution[Math.floor(i / n)][i % n] === 1;
  let target = marks.findIndex((m, i) => m === 1 && !sol(i));
  if (target < 0) target = marks.findIndex((m, i) => m !== 1 && sol(i));
  const wrongStar = target >= 0 && marks[target] === 1;
  if (target < 0) return;
  const batch: { i: number; from: Mark }[] = [];
  setMark(target, wrongStar ? 2 : 1, batch);
  hints++;
  cells[target].classList.remove("hinted", "wrongflash");
  void cells[target].offsetWidth;
  cells[target].classList.add(wrongStar ? "wrongflash" : "hinted");
  sfx.hint();
  afterChange(batch);
};

function setMode(m: 1 | 2) {
  mode = m;
  $("mode-star").setAttribute("aria-pressed", String(m === 1));
  $("mode-gap").setAttribute("aria-pressed", String(m === 2));
}
$("mode-star").onclick = () => setMode(1);
$("mode-gap").onclick = () => setMode(2);

// Pointer: press a cell, drag along its row or column to paint the same action.
let drag: { start: number; action: Mark; axis: "r" | "c" | null; batch: { i: number; from: Mark }[]; last: number } | null = null;

function cellAt(x: number, y: number): number | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  const i = el?.closest<HTMLElement>(".cell")?.dataset.i;
  return i === undefined ? null : Number(i);
}

function applyAt(i: number) {
  if (!drag) return;
  if (setMark(i, drag.action, drag.batch)) {
    if (drag.action === 1) sfx.star(Math.floor(i / n) + (i % n));
    else if (drag.action === 2) sfx.gap();
    else sfx.clear();
  }
}

board.addEventListener("contextmenu", (e) => e.preventDefault());
board.addEventListener("pointerdown", (e) => {
  unlockAudio();
  if (won || !running) return;
  const i = cellAt(e.clientX, e.clientY);
  if (i === null) return;
  e.preventDefault();
  board.setPointerCapture(e.pointerId);
  const want: 1 | 2 = e.button === 2 ? 2 : mode;
  const action: Mark = marks[i] === want ? 0 : want;
  drag = { start: i, action, axis: null, batch: [], last: i };
  cursor = i;
  highlight(i);
  applyAt(i);
});
board.addEventListener("pointermove", (e) => {
  if (!drag) {
    if (e.pointerType === "mouse") highlight(cellAt(e.clientX, e.clientY));
    return;
  }
  let i = cellAt(e.clientX, e.clientY);
  if (i === null || i === drag.last) return;
  const sr = Math.floor(drag.start / n), sc = drag.start % n;
  if (!drag.axis) drag.axis = Math.floor(i / n) === sr ? "r" : i % n === sc ? "c" : Math.abs(Math.floor(i / n) - sr) > Math.abs((i % n) - sc) ? "c" : "r";
  // Lock to the first direction so a wobbly finger still paints a straight line.
  const r = drag.axis === "r" ? sr : Math.floor(i / n);
  const c = drag.axis === "c" ? sc : i % n;
  i = r * n + c;
  const a0 = drag.axis === "r" ? sc : sr, a1 = drag.axis === "r" ? c : r;
  for (let k = Math.min(a0, a1); k <= Math.max(a0, a1); k++) applyAt(drag.axis === "r" ? sr * n + k : k * n + sc);
  drag.last = i;
  highlight(i);
});
const endDrag = () => {
  if (!drag) return;
  const b = drag.batch;
  drag = null;
  afterChange(b);
};
board.addEventListener("pointerup", endDrag);
board.addEventListener("pointercancel", endDrag);
board.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !drag) highlight(null); });

// Keyboard: arrows move, Space or Enter lights a star, X marks a gap.
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" || e.key.toLowerCase() === "p") { if (!$("game").hidden && !won) togglePause(); return; }
  if (!running || won || $("game").hidden) return;
  const r = Math.floor(cursor / n), c = cursor % n;
  const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  if (moves[e.key]) {
    e.preventDefault();
    const [dr, dc] = moves[e.key];
    cursor = ((r + dr + n) % n) * n + ((c + dc + n) % n);
  } else if (e.key === " " || e.key === "Enter" || e.key.toLowerCase() === "x") {
    e.preventDefault();
    unlockAudio();
    const want: 1 | 2 = e.key.toLowerCase() === "x" ? 2 : 1;
    drag = { start: cursor, action: marks[cursor] === want ? 0 : want, axis: null, batch: [], last: cursor };
    applyAt(cursor);
    endDrag();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    $("btn-undo").click();
    return;
  } else return;
  cells.forEach((el, j) => { el.classList.toggle("cursor", j === cursor); el.tabIndex = j === cursor ? 0 : -1; });
  highlight(cursor);
});

// ---------- Winning ----------
function checkWin() {
  for (let k = 0; k < n; k++) if (!lineDone("row", k) || !lineDone("col", k)) return;
  won = true;
  running = false;
  for (let i = 0; i < n * n; i++) {
    if (marks[i] === 2) { marks[i] = 0; paint(i); }
    cells[i].style.setProperty("--d", `${((i * 37) % 23) / 10}s`);
  }
  board.classList.add("won");
  highlight(null);
  sfx.win();
  const stars = hints === 0 ? 3 : hints <= 2 ? 2 : 1;
  const prev = records[chart.id];
  records[chart.id] = { time: prev ? Math.min(prev.time, elapsed) : elapsed, stars: Math.max(prev?.stars ?? 0, stars) };
  store.set("records", records);
  store.set("progress", null);
  updateUndo();
  setTimeout(() => showWin(stars), 1500);
}

function miniPic(rows: string[], cls: string) {
  const el = document.createElement("div");
  el.className = cls;
  el.style.gridTemplateColumns = `repeat(${rows.length}, auto)`;
  el.innerHTML = rows.join("").split("").map((ch) => `<i class="${ch === "#" ? "on" : ""}"></i>`).join("");
  return el;
}

function showWin(stars: number) {
  $("w-name").textContent = chart.name;
  $("w-legend").textContent = chart.legend;
  const pic = $("w-pic");
  pic.replaceWith(Object.assign(miniPic(chart.rows, "pic"), { id: "w-pic" }));
  $("w-stars").innerHTML = [1, 2, 3].map((k) => `<span class="${k <= stars ? "" : "off"}">★</span>`).join("");
  $("w-stars").setAttribute("aria-label", `${stars} of 3 stars`);
  $("w-time").textContent = fmt(elapsed);
  $("w-hints").textContent = String(hints);
  $("w-best").textContent = fmt(records[chart.id].time);
  const nextIdx = ALL.indexOf(chart) + 1;
  $("btn-next").textContent = nextIdx < ALL.length ? "Next chart" : "Back to the sky map";
  show("win");
}

// ---------- Screens ----------
function show(id: "start" | "how" | "pause" | "win" | "map" | null) {
  for (const s of ["start", "how", "pause", "win", "map"]) $(s).hidden = s !== id;
  running = id === null && !won && !$("game").hidden;
  if (id === "start") renderProgressLine();
  if (id === "map") renderMap();
}

function startChart(c: Chart, fresh = false) {
  $("game").hidden = false;
  load(c, fresh);
  show(null);
  requestAnimationFrame(layout);
}

function nextUnsolved(): Chart {
  const last = store.get<string | null>("last", null);
  const saved = store.get<Progress | null>("progress", null);
  if (saved && last === saved.id) return ALL.find((c) => c.id === saved.id) ?? ALL[0];
  return ALL.find((c) => !records[c.id]) ?? ALL[0];
}

function togglePause() {
  if (!$("pause").hidden) { show(null); return; }
  if (!running) return;
  $("pause-info").textContent = `${$("g-sub").textContent} · ${fmt(elapsed)} so far · ${hints} hint${hints === 1 ? "" : "s"}`;
  show("pause");
}

function renderProgressLine() {
  const done = ALL.filter((c) => records[c.id]).length;
  $("progress-line").textContent = done ? `${done} of ${ALL.length} constellations found` : "30 constellations are waiting to be found.";
  const saved = store.get<Progress | null>("progress", null);
  $("btn-play").textContent = saved && saved.marks.some((m) => m === 1) ? "Continue" : done ? "Next chart" : "Start";
}

function renderMap() {
  const next = nextUnsolved();
  const done = ALL.filter((c) => records[c.id]).length;
  $("map-count").textContent = `${done} of ${ALL.length} found. Tap any chart to play it.`;
  for (const [boxId, list] of [["map-starters", STARTERS], ["map-charts", CHARTS]] as const) {
    const box = $(boxId);
    box.innerHTML = "";
    list.forEach((c, k) => {
      const rec = records[c.id];
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chart-card" + (c === next ? " next" : "");
      if (rec) b.appendChild(miniPic(c.rows, "mini"));
      else { const q = document.createElement("span"); q.className = "q"; q.textContent = "?"; b.appendChild(q); }
      const nm = document.createElement("span");
      nm.className = "nm";
      nm.textContent = rec ? c.name : `${boxId === "map-starters" ? "Practice" : "Chart"} ${k + 1}`;
      b.appendChild(nm);
      const st = document.createElement("span");
      st.className = "st";
      st.textContent = rec ? "★".repeat(rec.stars) + "☆".repeat(3 - rec.stars) + ` ${fmt(rec.time)}` : c === next ? "Up next" : "";
      b.appendChild(st);
      b.onclick = () => { unlockAudio(); startChart(c); };
      box.appendChild(b);
    });
  }
}

$("btn-play").onclick = () => { unlockAudio(); startChart(nextUnsolved()); };
$("btn-open-map").onclick = () => show("map");
$("btn-how").onclick = () => show("how");
$("btn-map").onclick = () => show("map");
$("btn-pause").onclick = () => togglePause();
$("btn-resume").onclick = () => show(null);
$("btn-restart").onclick = () => startChart(chart, true);
$("btn-pause-map").onclick = () => show("map");
$("btn-pause-how").onclick = () => show("how");
$("btn-again").onclick = () => startChart(chart, true);
$("btn-win-map").onclick = () => show("map");
$("btn-next").onclick = () => {
  const nextIdx = ALL.indexOf(chart) + 1;
  if (nextIdx < ALL.length) startChart(ALL[nextIdx], true); else show("map");
};
document.querySelectorAll<HTMLElement>("[data-close]").forEach((b) => {
  b.onclick = () => show($("game").hidden ? "start" : won ? "win" : null);
});
$("btn-mute").onclick = () => { setMuted(!isMuted()); renderMute(); };
function renderMute() { $("btn-mute").textContent = isMuted() ? "🔇" : "🔊"; $("btn-mute").setAttribute("aria-label", isMuted() ? "Unmute" : "Mute"); }
renderMute();

// Pause when the tab or app is hidden.
document.addEventListener("visibilitychange", () => { if (document.hidden && running) togglePause(); });
window.addEventListener("blur", () => { if (running) togglePause(); });
window.addEventListener("resize", () => { if (!$("game").hidden) layout(); sizeSky(); });

// ---------- Background sky ----------
const sky = $<HTMLCanvasElement>("sky");
const sctx = sky.getContext("2d")!;
let dots: { x: number; y: number; r: number; p: number }[] = [];
function sizeSky() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  sky.width = innerWidth * dpr;
  sky.height = innerHeight * dpr;
  sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  dots = Array.from({ length: Math.round((innerWidth * innerHeight) / 5000) }, () => ({ x: rnd() * innerWidth, y: rnd() * innerHeight, r: rnd() * 1.3 + 0.3, p: rnd() * 6.28 }));
}
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
function drawSky(t: number) {
  sctx.clearRect(0, 0, innerWidth, innerHeight);
  for (const d of dots) {
    const a = calm ? 0.6 : 0.35 + 0.35 * Math.sin(t / 900 + d.p);
    sctx.fillStyle = `rgba(244, 236, 216, ${a})`;
    sctx.beginPath();
    sctx.arc(d.x, d.y, d.r, 0, 6.283);
    sctx.fill();
  }
}
sizeSky();
requestAnimationFrame(tick);
show("start");

// For automated checks.
(window as unknown as { __game: object }).__game = {
  get state() { return { id: chart.id, won, running, hints, elapsed }; },
  solve() { for (let i = 0; i < n * n; i++) marks[i] = solution[Math.floor(i / n)][i % n] ? 1 : 0; for (let i = 0; i < n * n; i++) paint(i); refreshClues(); checkWin(); },
  load(id: string) { const c = ALL.find((x) => x.id === id); if (c) startChart(c, true); },
};
