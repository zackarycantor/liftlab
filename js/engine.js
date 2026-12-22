// Stats engine for the geo lift demo. Pure functions, no UI.
// Two ways to read a test, with the same result shape:
//   1. Synthetic control (the GeoLift idea): a weighted blend of control markets that tracked
//      the test markets before launch stands in for "what would have happened".
//      The range comes from placebo tests: rerun the same read on past windows where nothing
//      happened and see how wrong it is by chance.
//   2. Bayesian regression: the same idea, but the weights are uncertain, so we get a full
//      posterior and can say "there is an X% chance this channel pays back".

import { rng, randn, CHANNELS, platformClaims } from "./data.js";

// ---------- small helpers ----------
export const sum = (a, from = 0, to = a.length - 1) => { let s = 0; for (let i = from; i <= to; i++) s += a[i]; return s; };
export const mean = (a, from = 0, to = a.length - 1) => sum(a, from, to) / (to - from + 1);
export function quantile(arr, q) {
  const s = Float64Array.from(arr).sort();
  const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export function aggregate(series, ids) {
  const out = new Float64Array(series[0].length);
  for (const id of ids) { const s = series[id]; for (let i = 0; i < out.length; i++) out[i] += s[i]; }
  return out;
}
function spendIn(ws, kind, channel, ids, from, to) {
  let s = 0;
  for (const id of ids) { const x = ws[kind][channel][id]; for (let i = from; i <= to; i++) s += x[i]; }
  return s;
}

// Euclidean projection onto the simplex {w >= 0, sum w = 1}
function projectSimplex(v) {
  const u = Array.from(v).sort((a, b) => b - a);
  let css = 0, theta = 0;
  for (let i = 0; i < u.length; i++) {
    css += u[i];
    const t = (css - 1) / (i + 1);
    if (u[i] - t > 0) theta = t;
  }
  return v.map(x => Math.max(x - theta, 0));
}

// ---------- synthetic control ----------
// Fit weights on [from, to]. Every series is scaled to a mean of 1 over the fit window,
// so the blend matches the *shape* of the test markets, then we scale back.
export function scFit(y, X, from, to) {
  const K = X.length, T = to - from + 1;
  const yMean = mean(y, from, to);
  const xMean = X.map(x => mean(x, from, to));
  const G = Array.from({ length: K }, () => new Float64Array(K));
  const b = new Float64Array(K);
  for (let t = from; t <= to; t++) {
    const yt = y[t] / yMean;
    for (let j = 0; j < K; j++) {
      const xj = X[j][t] / xMean[j];
      b[j] += xj * yt;
      const Gj = G[j];
      for (let k = j; k < K; k++) Gj[k] += xj * X[k][t] / xMean[k];
    }
  }
  for (let j = 0; j < K; j++) for (let k = 0; k < j; k++) G[j][k] = G[k][j];
  // step size from the largest eigenvalue (power iteration)
  let v = new Float64Array(K).fill(1 / Math.sqrt(K)), L = 1;
  for (let it = 0; it < 30; it++) {
    const w = new Float64Array(K);
    for (let j = 0; j < K; j++) for (let k = 0; k < K; k++) w[j] += G[j][k] * v[k];
    L = Math.hypot(...w); v = w.map(x => x / L);
  }
  // accelerated projected gradient (FISTA)
  let w = new Float64Array(K).fill(1 / K), z = Float64Array.from(w), tk = 1;
  for (let it = 0; it < 1500; it++) {
    const g = new Float64Array(K);
    for (let j = 0; j < K; j++) { let s = -b[j]; const Gj = G[j]; for (let k = 0; k < K; k++) s += Gj[k] * z[k]; g[j] = s; }
    const wNew = projectSimplex(z.map((x, j) => x - g[j] / L));
    const tNew = (1 + Math.sqrt(1 + 4 * tk * tk)) / 2;
    z = wNew.map((x, j) => x + ((tk - 1) / tNew) * (x - w[j]));
    w = wNew; tk = tNew;
  }
  const predict = (t) => { let s = 0; for (let j = 0; j < K; j++) s += w[j] * X[j][t] / xMean[j]; return s * yMean; };
  // fit quality on the fit window
  let se = 0, ape = 0;
  for (let t = from; t <= to; t++) { const e = y[t] - predict(t); se += e * e; ape += Math.abs(e) / y[t]; }
  return { w, predict, rmse: Math.sqrt(se / T), mape: ape / T };
}

// Placebo errors: pretend a test started on past dates where nothing happened.
// Returns, for each test length L, the relative error (actual - predicted) / predicted.
export function placeboErrors(y, X, testStart, lengths, trainDays = 182, lookback = 365, step = 7) {
  const maxL = Math.max(...lengths);
  const errs = Object.fromEntries(lengths.map(L => [L, []]));
  for (let s = testStart - lookback; s + maxL <= testStart; s += step) {
    if (s - trainDays < 0) continue;
    const fit = scFit(y, X, s - trainDays, s - 1);
    let act = 0, pred = 0, li = 0;
    const sorted = [...lengths].sort((a, b) => a - b);
    for (let i = 0; i < maxL; i++) {
      act += y[s + i]; pred += fit.predict(s + i);
      if (i + 1 === sorted[li]) { errs[sorted[li]].push((act - pred) / pred); li++; }
    }
  }
  return errs;
}

// ---------- step 01: match markets ----------
// Split markets into one test cell per channel plus a shared control pool.
// The biggest markets stay in control (they are hard to match and expensive to go dark in).
// Cells are balanced by size, then we keep the split whose cells are tracked best by
// a synthetic control on the pre-period.
export function matchMarkets(ws, { perCell = 6, excludeTop = 4, trials = 80, seed = 7, fitDays = 182, channels = CHANNELS.map(c => c.id) } = {}) {
  const r = rng(seed);
  const series = ws.sales;
  const M = ws.markets.length, end = ws.testStartIdx - 1, from = end - fitDays + 1;
  const bySize = ws.markets.map(m => m.id).sort((a, b) => ws.markets[b].share - ws.markets[a].share);
  const eligible = bySize.slice(excludeTop);
  const nC = channels.length;
  const blocks = [];
  for (let i = 0; i + nC <= eligible.length; i += nC) blocks.push(eligible.slice(i, i + nC));
  const band = blocks.length / perCell;
  let best = null;
  for (let t = 0; t < trials; t++) {
    const cells = Object.fromEntries(channels.map(c => [c, []]));
    for (let k = 0; k < perCell; k++) {
      const blk = blocks[Math.floor(k * band + r() * band)];
      const perm = [...blk].sort(() => r() - 0.5);
      channels.forEach((c, i) => cells[c].push(perm[i]));
    }
    const inTest = new Set(Object.values(cells).flat());
    const control = bySize.filter(id => !inTest.has(id));
    const X = control.map(id => series[id]);
    let worst = 0;
    const fits = {};
    for (const c of channels) {
      const y = aggregate(series, cells[c]);
      const f = scFit(y, X, from, end);
      fits[c] = f; worst = Math.max(worst, f.mape);
    }
    if (!best || worst < best.score) best = { score: worst, cells, control, fits };
  }
  return best;
}

// Rebuild a design (control pool + fit quality) from saved cells
export function designFromCells(ws, cells, { fitDays = 182 } = {}) {
  const inTest = new Set(Object.values(cells).flat());
  const control = ws.markets.map(m => m.id).filter(id => !inTest.has(id))
    .sort((a, b) => ws.markets[b].share - ws.markets[a].share);
  const end = ws.testStartIdx - 1, from = end - fitDays + 1, X = control.map(id => ws.sales[id]);
  const fits = {};
  for (const [c, ids] of Object.entries(cells)) fits[c] = scFit(aggregate(ws.sales, ids), X, from, end);
  return { cells, control, fits, score: Math.max(...Object.values(fits).map(f => f.mape)) };
}

// ---------- step 02: plan the test (power) ----------
// For each cell and test length: the smallest drop in sales the design can reliably see
// (80% of the time, at 90% confidence), and what that means in return per dollar.
export function powerCheck(ws, design, { lengths = [14, 21, 28, 42, 56], trainDays = 182, power = 0.8, alpha = 0.1 } = {}) {
  const series = ws.sales;
  const X = design.control.map(id => series[id]);
  const out = {};
  for (const [c, ids] of Object.entries(design.cells)) {
    const y = aggregate(series, ids);
    const errs = placeboErrors(y, X, ws.testStartIdx, lengths, trainDays);
    out[c] = lengths.map(L => {
      const e = errs[L];
      const crit = quantile(e, alpha / 2);              // a drop has to beat this to count
      // smallest true drop d such that (error - d) < crit in at least `power` of the windows
      const need = quantile(e.map(x => x - crit), power);
      const mdePct = Math.max(need, 0);
      const salesL = mean(y, ws.testStartIdx - 56, ws.testStartIdx - 1) * L;
      const spendL = spendIn(ws, "plannedSpend", c, ids, ws.testStartIdx - 56, ws.testStartIdx - 1) / 56 * L;
      // expected half-width of the 90% range, in return per $1: how close to breakeven a channel can sit and still get a call
      const rangeHalf = (quantile(e, 1 - alpha / 2) - crit) / 2 * salesL / spendL;
      return { days: L, mdePct, mdeSales: mdePct * salesL, spendHeld: spendL, minIroas: mdePct * salesL / spendL, rangeHalf, windows: e.length };
    });
  }
  return out;
}

// ---------- step 03: read the lift ----------
export function decide(probAbove, ciLo, ciHi, breakeven) {
  if (ciLo <= 0 && ciHi > 0 && probAbove > 0.2 && probAbove < 0.8) return { call: "Hold", why: "Inconclusive: the range is too wide to call. Keep spend flat and retest with a larger cell, sized at the Plan step so the range is narrow enough to call." };
  if (probAbove >= 0.8) return { call: "Scale", why: "Clearly pays back at current spend. Step spend up in stages and let the MMM's response curve set how far." };
  if (probAbove <= 0.2 && ciLo <= 0) return { call: "Cut", why: "We can't rule out zero effect, and even the top of the range is below breakeven. Reduce spend and move it to a channel that pays back." };
  if (probAbove <= 0.2) return { call: "Cut", why: "Very likely below breakeven. Reduce spend and move it to the channel that pays back." };
  return { call: "Hold", why: "Close to breakeven. Keep spend flat and refine the creative or targeting before the next test." };
}

function summarize(ws, c, ids, actual, predicted, draws, method, extra = {}, qLo = 0.05, qHi = 0.95) {
  const lost = predicted - actual;                     // sales the dark markets gave up
  const held = spendIn(ws, "plannedSpend", c, ids, ws.testStartIdx, ws.testEndIdx);
  const be = 1 / ws.cfg.margin;
  const iroasDraws = draws.map(l => l / held);
  const lo = quantile(iroasDraws, qLo), hi = quantile(iroasDraws, qHi);
  const probAbove = iroasDraws.filter(x => x > be).length / iroasDraws.length;
  const probPositive = draws.filter(x => x > 0).length / draws.length;
  return {
    channel: c, method, markets: ids, actual, predicted, lostSales: lost, liftPct: lost / predicted,
    lostLo: quantile(draws, qLo), lostHi: quantile(draws, qHi),
    spendHeld: held, iroas: lost / held, iroasLo: lo, iroasHi: hi, breakeven: be,
    probAbove, probPositive, truth: ws.cfg.truth[c], ...decide(probAbove, lo, hi, be),
    iroasDraws, ...extra
  };
}

export function readSyntheticControl(ws, design, c, { trainDays = 182, lookback = 520 } = {}) {
  const ids = design.cells[c], series = ws.sales;
  const y = aggregate(series, ids), X = design.control.map(id => series[id]);
  const s0 = ws.testStartIdx, s1 = ws.testEndIdx, L = s1 - s0 + 1;
  const fit = scFit(y, X, s0 - trainDays, s0 - 1);
  let actual = 0, predicted = 0;
  for (let t = s0; t <= s1; t++) { actual += y[t]; predicted += fit.predict(t); }
  const errs = placeboErrors(y, X, s0, [L], trainDays, Math.min(lookback, s0 - trainDays))[L];
  // If the read is off by e (as in the placebo windows), the true loss is predicted*(1+e) - actual
  const draws = errs.map(e => predicted * (1 + e) - actual);
  const chartFrom = s0 - 84;
  const chart = [];
  for (let t = chartFrom; t <= s1; t++) chart.push({ t, actual: y[t], counterfactual: fit.predict(t) });
  const weights = design.control.map((id, j) => ({ market: ws.markets[id].name, w: fit.w[j] }))
    .filter(x => x.w > 0.005).sort((a, b) => b.w - a.w);
  return summarize(ws, c, ids, actual, predicted, draws, "Synthetic control",
    { preFitMape: fit.mape, weights, chart, placeboWindows: errs.length },
    ...conformalLevels(errs.length));
}

// Small-sample (conformal) correction: with n placebo windows, widen the 5%/95% cut points
// so the range keeps 90% coverage instead of a little less.
function conformalLevels(n, alpha = 0.1) {
  const lo = Math.max(0, (alpha / 2 * (n + 1) - 1) / (n - 1));
  return [lo, 1 - lo];
}

// ----- Bayesian regression on weekly sales -----
function cholesky(A) {
  const n = A.length, L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j];
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
  }
  return L;
}
function cholSolve(L, b) {
  const n = L.length, z = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * z[k]; z[i] = s / L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { let s = z[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}
function gammaSample(r, a) { // Marsaglia-Tsang, a >= 1
  const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do { x = randn(r); v = 1 + c * x; } while (v <= 0);
    v = v * v * v; const u = r();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
function weekly(series, testStart, nPre, nPost) {
  const out = new Float64Array(nPre + nPost);
  for (let w = 0; w < nPre + nPost; w++) {
    const s = testStart + (w - nPre) * 7;
    let t = 0; for (let i = 0; i < 7; i++) t += series[s + i]; out[w] = t;
  }
  return out;
}

// Model: weekly test sales = sum_k beta_k * control_k + noise (all scaled to a pre-period mean of 1).
// Prior: weights centred on an even blend, noise level about 3% a week.
export function readBayesian(ws, design, c, { preWeeks = 52, draws = 4000, priorSd = null, seed = 11 } = {}) {
  const ids = design.cells[c], series = ws.sales;
  const L = ws.testEndIdx - ws.testStartIdx + 1, nPost = Math.round(L / 7);
  const y = weekly(aggregate(series, ids), ws.testStartIdx, preWeeks, nPost);
  const X = design.control.map(id => weekly(series[id], ws.testStartIdx, preWeeks, nPost));
  const K = X.length, yM = mean(y, 0, preWeeks - 1), xM = X.map(x => mean(x, 0, preWeeks - 1));
  const yn = y.map(v => v / yM), Xn = X.map((x, k) => x.map(v => v / xM[k]));
  const s0 = 0.03, sdW = priorSd ?? 2 / K, g = (sdW / s0) ** 2;
  const m0 = new Float64Array(K).fill(1 / K);
  const A = Array.from({ length: K }, (_, j) => new Float64Array(K));
  const b = new Float64Array(K);
  let yy = 0;
  for (let t = 0; t < preWeeks; t++) {
    yy += yn[t] * yn[t];
    for (let j = 0; j < K; j++) { b[j] += Xn[j][t] * yn[t]; for (let k = 0; k < K; k++) A[j][k] += Xn[j][t] * Xn[k][t]; }
  }
  for (let j = 0; j < K; j++) { A[j][j] += 1 / g; b[j] += m0[j] / g; }
  const LA = cholesky(A);
  const mn = cholSolve(LA, b);
  let mAm = 0; for (let j = 0; j < K; j++) { let s = 0; for (let k = 0; k < K; k++) s += A[j][k] * mn[k]; mAm += mn[j] * s; }
  const a0 = 2, b0 = s0 * s0;
  const an = a0 + preWeeks / 2;
  const bn = b0 + 0.5 * (yy + m0.reduce((s, v) => s + v * v, 0) / g - mAm);
  // Vn = A^-1, so beta = mn + sigma * L^-T z with A = L L^T
  // Weekly residuals are correlated (a good week tends to follow a good week). Estimate that
  // correlation and widen the noise on the multi-week total to match.
  const res = [];
  for (let t = 0; t < preWeeks; t++) { let p = 0; for (let k = 0; k < K; k++) p += mn[k] * Xn[k][t]; res.push(yn[t] - p); }
  let num = 0, den = 0; for (let t = 0; t < preWeeks; t++) { den += res[t] * res[t]; if (t) num += res[t] * res[t - 1]; }
  const rho = Math.min(Math.max(num / den, 0), 0.9);
  const inflate = Math.sqrt((1 + rho) / (1 - rho));
  const r = rng(seed);
  let actual = 0; for (let w = preWeeks; w < preWeeks + nPost; w++) actual += y[w];
  const lostDraws = [], predDraws = [];
  for (let d = 0; d < draws; d++) {
    const sig2 = bn / gammaSample(r, an), sig = Math.sqrt(sig2);
    const z = Array.from({ length: K }, () => randn(r));
    const u = new Float64Array(K);           // solve L^T u = z
    for (let i = K - 1; i >= 0; i--) { let s = z[i]; for (let k = i + 1; k < K; k++) s -= LA[k][i] * u[k]; u[i] = s / LA[i][i]; }
    let pred = 0;
    for (let w = preWeeks; w < preWeeks + nPost; w++) {
      let p = 0; for (let k = 0; k < K; k++) p += (mn[k] + sig * u[k] * inflate) * Xn[k][w];
      pred += (p + sig * inflate * randn(r)) * yM;
    }
    predDraws.push(pred); lostDraws.push(pred - actual);
  }
  const predicted = mean(predDraws);
  // posterior fit check on the pre-period
  let ape = 0; for (let t = 0; t < preWeeks; t++) { let p = 0; for (let k = 0; k < K; k++) p += mn[k] * Xn[k][t]; ape += Math.abs(yn[t] - p) / yn[t]; }
  return summarize(ws, c, ids, actual, predicted, lostDraws, "Bayesian regression",
    { preFitMape: ape / preWeeks, noiseSd: Math.sqrt(bn / (an - 1)), residualCorr: rho });
}

// Lift result -> a prior for Meridian's ROI parameter (lognormal, as Meridian's ROI priors are)
export function meridianPrior(res) {
  const m = Math.max(res.iroas, 0.05);
  const sd = Math.max((res.iroasHi - res.iroasLo) / (2 * 1.645), 0.05);
  const s2 = Math.log(1 + (sd / m) ** 2);
  return { channel: res.channel, mu: Math.log(m) - s2 / 2, sigma: Math.sqrt(s2), meanRoi: m, sdRoi: sd };
}

export { platformClaims };
