// Validation study: rerun the whole pipeline on many simulated worlds (different seeds)
// and check bias and how often the 90% range contains the true value.
import { WORKSPACES, CHANNELS, generateHistory, applyDarkTest } from "../js/data.js";
import { matchMarkets, readSyntheticControl, readBayesian } from "../js/engine.js";

const N = Number(process.argv[2] || 20);
const base = WORKSPACES[0];
const stats = {};
for (const m of ["sc", "by"]) for (const c of CHANNELS) stats[m + c.id] = { err: [], cover: 0, width: [] };
for (let s = 1; s <= N; s++) {
  const cfg = { ...base, seed: Number(process.argv[3] || 1000) + s };
  const hist = generateHistory(cfg);
  const design = matchMarkets(applyDarkTest(hist, {}), { perCell: cfg.marketsPerCell, trials: 30 });
  const ws = applyDarkTest(hist, design.cells);
  for (const c of CHANNELS) {
    for (const [m, fn] of [["sc", readSyntheticControl], ["by", readBayesian]]) {
      const r = fn(ws, design, c.id), st = stats[m + c.id];
      st.err.push(r.iroas - r.truth); st.width.push(r.iroasHi - r.iroasLo);
      if (r.truth >= r.iroasLo && r.truth <= r.iroasHi) st.cover++;
    }
  }
  process.stdout.write(".");
}
console.log();
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
const rms = a => Math.sqrt(avg(a.map(x => x * x)));
for (const [k, st] of Object.entries(stats))
  console.log(`${k.padEnd(9)} bias ${avg(st.err).toFixed(3)}  rmse ${rms(st.err).toFixed(3)}  90% coverage ${(st.cover / N * 100).toFixed(0)}%  avg width ${avg(st.width).toFixed(2)}`);

