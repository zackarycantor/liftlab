// Checks that the engine recovers the known truth on the synthetic data.
import { WORKSPACES, CHANNELS, platformClaims } from "../js/data.js";
import { buildWorkspace } from "../js/workspace.js";
import { readSyntheticControl, readBayesian, powerCheck, meridianPrior } from "../js/engine.js";

const f = (x, d = 2) => x.toFixed(d);
for (const cfg of WORKSPACES) {
  let t0 = Date.now();
  const { ws, design } = buildWorkspace(cfg.id);
  console.log(`\n== ${cfg.name}  (${ws.dates[0]} to ${ws.dates.at(-1)}, test from ${ws.dates[ws.testStartIdx]})  build ${Date.now() - t0}ms`);
  for (const c of CHANNELS) console.log(`  ${c.id.padEnd(7)} cell: ${design.cells[c.id].map(i => ws.markets[i].name).join(", ")}  (fit MAPE ${f(design.fits[c.id].mape * 100, 1)}%)`);
  t0 = Date.now();
  const pw = powerCheck(ws, design);
  console.log(`  power check ${Date.now() - t0}ms; min detectable iROAS by days:`);
  for (const c of CHANNELS) console.log(`    ${c.id.padEnd(7)} ` + pw[c.id].map(p => `${p.days}d ${f(p.minIroas)} (${f(p.mdePct * 100, 1)}%)`).join(" | "));
  const claims = platformClaims(ws, ws.testStartIdx, ws.testEndIdx);
  for (const c of CHANNELS) {
    t0 = Date.now();
    const sc = readSyntheticControl(ws, design, c.id);
    const t1 = Date.now() - t0; t0 = Date.now();
    const by = readBayesian(ws, design, c.id);
    const t2 = Date.now() - t0;
    console.log(`  ${c.id.padEnd(7)} truth ${f(sc.truth)} | platform ${f(claims[c.id].roas)} | SC ${f(sc.iroas)} [${f(sc.iroasLo)}, ${f(sc.iroasHi)}] P>be ${f(sc.probAbove)} ${sc.call} (${t1}ms, ${sc.placeboWindows} placebos, lift ${f(sc.liftPct * 100, 1)}%)`
      + ` | Bayes ${f(by.iroas)} [${f(by.iroasLo)}, ${f(by.iroasHi)}] P>be ${f(by.probAbove)} ${by.call} (${t2}ms) | breakeven ${f(sc.breakeven)}`);
    const mp = meridianPrior(sc);
    console.log(`          Meridian ROI prior: LogNormal(mu=${f(mp.mu, 3)}, sigma=${f(mp.sigma, 3)})`);
  }
}
