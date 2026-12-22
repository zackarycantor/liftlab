// Runs the heavy math off the main thread so the page never freezes.
// Messages in:  { id, op, wsId, args }
// Messages out: { id, ok, result | error }
import { buildWorkspace } from "./workspace.js";
import { powerCheck, readSyntheticControl, readBayesian, meridianPrior, aggregate, platformClaims, sum } from "./engine.js";
import { CHANNELS } from "./data.js";

const memo = {};

self.onmessage = (e) => {
  const { id, op, wsId, args = {} } = e.data;
  try {
    const key = JSON.stringify([op, wsId, args]);
    if (!(key in memo)) memo[key] = run(op, wsId, args);
    self.postMessage({ id, ok: true, result: memo[key] });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.stack) || err) });
  }
};

function run(op, wsId, args) {
  const { ws, design } = buildWorkspace(wsId);
  if (op === "overview") return overview(ws, design);
  if (op === "power") return powerCheck(ws, design);
  if (op === "read") {
    const fn = args.method === "bayes" ? readBayesian : readSyntheticControl;
    const r = fn(ws, design, args.channel);
    r.marketNames = r.markets.map(i => ws.markets[i].name);
    r.prior = meridianPrior(r);
    if (r.chart) r.chart = r.chart.map(p => ({ date: ws.dates[p.t], actual: p.actual, counterfactual: p.counterfactual }));
    return r;
  }
  throw new Error("Unknown op " + op);
}

function overview(ws, design) {
  const cfg = ws.cfg;
  const s0 = ws.testStartIdx, s1 = ws.testEndIdx;
  const fitDays = 182, from = s0 - fitDays, to = s0 - 1;
  const total = sum(ws.markets.map(m => m.share));
  const groupOf = {};
  for (const [c, ids] of Object.entries(design.cells)) for (const id of ids) groupOf[id] = c;
  const largest = new Set([...ws.markets].sort((a, b) => b.share - a.share).slice(0, 4).map(m => m.id));
  const markets = ws.markets.map(m => ({
    id: m.id, name: m.name, share: m.share / total,
    group: groupOf[m.id] || "control", largest: largest.has(m.id)
  }));
  const cells = {};
  for (const c of CHANNELS) {
    const ids = design.cells[c.id];
    const y = aggregate(ws.sales, ids);
    const fit = design.fits[c.id];
    const chart = [];
    for (let t = from; t <= to; t += 1) chart.push({ date: ws.dates[t], actual: y[t], synthetic: fit.predict(t) });
    cells[c.id] = {
      ids, names: ids.map(i => ws.markets[i].name),
      salesShare: sum(ids.map(i => ws.markets[i].share)) / total,
      preFitMape: fit.mape, chart
    };
  }
  const claims = platformClaims(ws, s0, s1);
  return {
    id: cfg.id, name: cfg.name, category: cfg.category, status: cfg.status, testName: cfg.testName, objective: cfg.objective,
    testStart: ws.dates[s0], testEnd: ws.dates[s1], testDays: cfg.testDays,
    fitStart: ws.dates[from], historyStart: ws.dates[0],
    margin: cfg.margin, truth: cfg.truth, platformRoas: cfg.platformRoas,
    monthlySpend: Object.fromEntries(CHANNELS.map(c => [c.id, cfg.spend[c.id] * 30.4])),
    claims, markets, cells, controlCount: design.control.length, nMarkets: ws.markets.length,
    worstFit: design.score
  };
}
