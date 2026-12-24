import { CHARTS, STARTERS } from "../src/charts.ts";
import { guideStars, toGrid } from "../src/solver.ts";
for (const ch of [...STARTERS, ...CHARTS]) {
  const n = ch.rows.length;
  const bad = ch.rows.some((r) => r.length !== n);
  const g = toGrid(ch.rows);
  const stars = g.flat().filter(Boolean).length;
  const t = performance.now();
  const giv = bad ? [] : guideStars(g);
  console.log(`${ch.id.padEnd(11)} ${n}x${n} stars=${String(stars).padStart(3)} guides=${giv.length}${bad ? " BAD ROW LENGTH" : ""} ${(performance.now() - t).toFixed(0)}ms`);
}
