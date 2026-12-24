// Nonogram helpers: clues from a picture, and a line-by-line logic solver.
// The solver only uses deductions a person can make one row or column at a time.

export type Cell = 0 | 1 | -1; // -1 unknown, 0 empty, 1 star

export function clue(line: number[]): number[] {
  const out: number[] = [];
  let run = 0;
  for (const v of line) {
    if (v === 1) run++;
    else if (run) { out.push(run); run = 0; }
  }
  if (run) out.push(run);
  return out.length ? out : [0];
}

export function cluesOf(grid: number[][]) {
  const n = grid.length;
  const rows = grid.map(clue);
  const cols = Array.from({ length: n }, (_, c) => clue(grid.map((r) => r[c])));
  return { rows, cols };
}

/** Every way to place the clue's runs in a line of length n that fits the known cells. */
function placements(c: number[], known: Cell[]): Cell[][] {
  const n = known.length;
  const runs = c[0] === 0 ? [] : c;
  const out: Cell[][] = [];
  const cur: Cell[] = new Array(n).fill(0);
  const fits = (from: number, to: number, v: Cell) => {
    for (let i = from; i < to; i++) if (known[i] !== -1 && known[i] !== v) return false;
    return true;
  };
  const go = (ri: number, pos: number) => {
    if (ri === runs.length) {
      if (fits(pos, n, 0)) { const line = cur.slice(); for (let i = pos; i < n; i++) line[i] = 0; out.push(line); }
      return;
    }
    const len = runs[ri];
    const restMin = runs.slice(ri + 1).reduce((a, b) => a + b + 1, 0);
    for (let s = pos; s + len + restMin <= n; s++) {
      if (!fits(pos, s, 0)) break;
      if (!fits(s, s + len, 1)) continue;
      if (s + len < n && known[s + len] === 1) continue;
      for (let i = pos; i < s; i++) cur[i] = 0;
      for (let i = s; i < s + len; i++) cur[i] = 1;
      if (s + len < n) cur[s + len] = 0;
      go(ri + 1, s + len + 1);
    }
  };
  go(0, 0);
  return out;
}

/** Fills in what logic allows. Returns the grid and whether it was fully solved (null = contradiction). */
export function lineSolve(rowClues: number[][], colClues: number[][], start: Cell[][]): { grid: Cell[][]; solved: boolean } | null {
  const n = rowClues.length;
  const g = start.map((r) => r.slice());
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        const known = pass === 0 ? g[i] : g.map((r) => r[i]);
        const ps = placements(pass === 0 ? rowClues[i] : colClues[i], known);
        if (!ps.length) return null;
        for (let j = 0; j < n; j++) {
          if (known[j] !== -1) continue;
          const v = ps[0][j];
          if (ps.every((p) => p[j] === v)) {
            if (pass === 0) g[i][j] = v; else g[j][i] = v;
            changed = true;
          }
        }
      }
    }
  }
  return { grid: g, solved: g.every((r) => r.every((v) => v !== -1)) };
}

/** Picks guide stars until the chart can be solved by logic alone. Deterministic. */
export function guideStars(picture: number[][]): [number, number][] {
  const n = picture.length;
  const { rows, cols } = cluesOf(picture);
  const givens: [number, number][] = [];
  for (;;) {
    const start: Cell[][] = Array.from({ length: n }, () => new Array(n).fill(-1));
    for (const [r, c] of givens) start[r][c] = 1;
    const res = lineSolve(rows, cols, start)!;
    if (res.solved) return givens;
    // Reveal the unknown star that unlocks the most cells.
    let best: [number, number] | null = null;
    let bestGain = -1;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (res.grid[r][c] !== -1 || picture[r][c] !== 1) continue;
      const s2 = res.grid.map((row) => row.slice());
      s2[r][c] = 1;
      const r2 = lineSolve(rows, cols, s2)!;
      const gain = r2.grid.flat().filter((v) => v !== -1).length;
      if (gain > bestGain) { bestGain = gain; best = [r, c]; }
    }
    givens.push(best!);
  }
}

export const toGrid = (rows: string[]) => rows.map((r) => [...r].map((ch) => (ch === "#" ? 1 : 0)));
