// Synthetic data for the geo lift demo.
// Everything is generated from a fixed seed, so every visitor sees the same numbers.
// The "truth" (what each channel really adds per dollar) is known, so we can check
// that the method recovers it.

export function rng(seed) {
  // mulberry32: small, fast, repeatable
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randn(r) {
  let u = 0, v = 0;
  while (u === 0) u = r();
  while (v === 0) v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export const MARKET_NAMES = [
  "New York", "Los Angeles", "Chicago", "Philadelphia", "Dallas-Ft. Worth", "Houston", "Atlanta",
  "Washington DC", "Boston", "San Francisco", "Phoenix", "Seattle", "Tampa", "Minneapolis",
  "Detroit", "Denver", "Orlando", "Miami", "Cleveland", "Sacramento", "Charlotte", "Portland",
  "Raleigh-Durham", "St. Louis", "Indianapolis", "Pittsburgh", "Nashville", "Baltimore",
  "Salt Lake City", "San Diego", "San Antonio", "Hartford", "Kansas City", "Columbus",
  "Austin", "Cincinnati", "Milwaukee", "Greenville-Spartanburg", "West Palm Beach",
  "Las Vegas", "Jacksonville", "Grand Rapids", "Harrisburg", "Birmingham", "Norfolk",
  "Oklahoma City", "Greensboro", "Albuquerque", "Louisville", "New Orleans", "Memphis",
  "Buffalo", "Providence", "Fresno", "Richmond", "Wilkes-Barre", "Little Rock", "Tulsa",
  "Knoxville", "Spokane"
];

export const CHANNELS = [
  { id: "meta", name: "Meta", note: "Facebook + Instagram" },
  { id: "google", name: "Google", note: "Non-brand search" },
  { id: "tiktok", name: "TikTok", note: "In-feed video" }
];

export function isoDate(d) { return d.toISOString().slice(0, 10); }
function addDays(d, n) { const x = new Date(d.getTime()); x.setUTCDate(x.getUTCDate() + n); return x; }

// Black Friday = day after the 4th Thursday of November
function blackFriday(year) {
  const nov1 = new Date(Date.UTC(year, 10, 1));
  const firstThu = 1 + ((4 - nov1.getUTCDay() + 7) % 7);
  return new Date(Date.UTC(year, 10, firstThu + 21 + 1));
}

function seasonal(d) {
  const doy = (d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5;
  let m = 1 + 0.08 * Math.cos(2 * Math.PI * (doy - 345) / 365);    // gentle winter high, summer low
  const bf = blackFriday(d.getUTCFullYear());
  const fromBF = (d - bf) / 864e5;
  if (fromBF >= -3 && fromBF <= 4) m *= 1.35 + 0.35 * Math.exp(-Math.abs(fromBF - 0.5) / 1.5); // BFCM
  const mon = d.getUTCMonth(), day = d.getUTCDate();
  if (mon === 11 && day <= 20) m *= 1.0 + 0.012 * day;             // December build
  if (mon === 11 && day >= 26) m *= 0.85;
  if (mon === 0 && day <= 20) m *= 0.92;                            // January lull
  return m;
}
const WEEKDAY = [1.08, 0.97, 0.96, 0.97, 0.98, 1.01, 1.06]; // Sun..Sat

/**
 * Build one client workspace.
 * cfg: { seed, name, startDate, testStart, testDays, dailySales, spend: {meta, google, tiktok},
 *        truth: {meta, google, tiktok}, platformRoas: {...}, margin, marketsPerCell }
 * Returns the raw series before any channel goes dark; applyDarkTest() adds the test.
 */
export function generateHistory(cfg) {
  const r = rng(cfg.seed);
  const start = new Date(cfg.startDate + "T00:00:00Z");
  const testStart = new Date(cfg.testStart + "T00:00:00Z");
  const nDays = Math.round((testStart - start) / 864e5) + cfg.testDays;
  const dates = Array.from({ length: nDays }, (_, i) => addDays(start, i));
  const M = MARKET_NAMES.length;

  // Market sizes: long-tailed, largest first (roughly how US metros are distributed)
  let sizes = MARKET_NAMES.map((_, i) => Math.pow(i + 1.6, -0.95) * Math.exp(0.15 * randn(r)));
  const tot = sizes.reduce((a, b) => a + b, 0);
  sizes = sizes.map(s => s / tot);

  // Each market has its own small seasonal wobble and its own channel tilt
  const wobAmp = sizes.map(() => 0.03 * r());
  const wobPh = sizes.map(() => 2 * Math.PI * r());
  const tilt = {};
  for (const c of CHANNELS) tilt[c.id] = sizes.map(() => Math.exp(0.15 * randn(r)));

  // National channel budgets: weekly rhythm and monthly flighting, heavier in Q4
  const flight = {};
  for (const c of CHANNELS) {
    flight[c.id] = {};
    for (const d of dates) {
      const k = d.getUTCFullYear() * 12 + d.getUTCMonth();
      if (!(k in flight[c.id])) flight[c.id][k] = 0.85 + 0.3 * r();
    }
  }
  const spendNat = {};
  for (const c of CHANNELS) {
    spendNat[c.id] = dates.map(d => {
      const k = d.getUTCFullYear() * 12 + d.getUTCMonth();
      const q4 = d.getUTCMonth() >= 10 ? 1.25 : 1;
      return cfg.spend[c.id] * flight[c.id][k] * q4 * (0.95 + 0.1 * r());
    });
  }

  // National baseline (sales that would happen with no paid media), with growth
  const growth = Math.log(1 + cfg.growth) / 365;
  let nat = 0;
  const natShock = dates.map(() => (nat = 0.7 * nat + 0.012 * randn(r)));
  const baseNat = dates.map((d, i) =>
    cfg.baseline * Math.exp(growth * (i - nDays)) * seasonal(d) * WEEKDAY[d.getUTCDay()] * (1 + natShock[i]));

  const sales = [], spend = {}, baseline = [];
  for (const c of CHANNELS) spend[c.id] = [];
  for (let m = 0; m < M; m++) {
    let ar = 0;
    const b = new Float64Array(nDays);
    for (let i = 0; i < nDays; i++) {
      const d = dates[i];
      const doy = (d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5;
      ar = 0.6 * ar + 0.05 * randn(r);                    // market-level persistent noise
      const daily = 0.04 * randn(r);                      // market-level day-to-day noise
      b[i] = sizes[m] * baseNat[i] * (1 + wobAmp[m] * Math.sin(2 * Math.PI * doy / 365 + wobPh[m]))
        * Math.exp(ar + daily);
    }
    baseline.push(b);
    for (const c of CHANNELS) {
      const s = new Float64Array(nDays);
      for (let i = 0; i < nDays; i++) s[i] = spendNat[c.id][i] * sizes[m] * tilt[c.id][m] * Math.exp(0.08 * randn(r));
      spend[c.id].push(s);
    }
  }
  // Spend shares should sum to the national budget
  for (const c of CHANNELS) {
    for (let i = 0; i < nDays; i++) {
      let s = 0; for (let m = 0; m < M; m++) s += spend[c.id][m][i];
      const k = spendNat[c.id][i] / s;
      for (let m = 0; m < M; m++) spend[c.id][m][i] *= k;
    }
  }

  const markets = MARKET_NAMES.map((name, i) => ({ id: i, name, share: sizes[i] }));
  const testStartIdx = nDays - cfg.testDays;
  return { cfg, dates: dates.map(isoDate), markets, baseline, spend, testStartIdx, testEndIdx: nDays - 1 };
}

// Media effect with a short carryover (adstock). Each dollar's total effect equals truth[c].
const CARRY = 0.25;
export function mediaEffect(spendSeries, iroas) {
  const out = new Float64Array(spendSeries.length);
  let stock = 0;
  for (let i = 0; i < spendSeries.length; i++) {
    stock = spendSeries[i] + CARRY * stock;
    out[i] = iroas * (1 - CARRY) * stock;
  }
  return out;
}

/**
 * Turn the chosen channel off in each cell's markets during the test window, then build sales.
 * cells: { meta: [marketIds], google: [...], tiktok: [...] }
 * Keeps the planned spend so the tool knows how much was held back.
 */
export function applyDarkTest(hist, cells) {
  const { cfg, baseline, spend, testStartIdx } = hist;
  const M = hist.markets.length, n = hist.dates.length;
  const actualSpend = {};
  for (const c of CHANNELS) actualSpend[c.id] = spend[c.id].map(s => Float64Array.from(s));
  for (const c of CHANNELS) {
    for (const m of (cells[c.id] || [])) {
      for (let i = testStartIdx; i < n; i++) actualSpend[c.id][m][i] = 0;
    }
  }
  const sales = [];
  for (let m = 0; m < M; m++) {
    const y = Float64Array.from(baseline[m]);
    for (const c of CHANNELS) {
      const eff = mediaEffect(actualSpend[c.id][m], cfg.truth[c.id]);
      for (let i = 0; i < n; i++) y[i] += eff[i];
    }
    for (let i = 0; i < n; i++) y[i] = Math.round(y[i] * 100) / 100;
    sales.push(y);
  }
  return { ...hist, sales, plannedSpend: spend, actualSpend, cells };
}

// What each platform's own dashboard would claim (inflated on purpose: they all take credit)
export function platformClaims(ws, fromIdx, toIdx) {
  const out = {};
  for (const c of CHANNELS) {
    let s = 0;
    for (const series of ws.actualSpend[c.id]) for (let i = fromIdx; i <= toIdx; i++) s += series[i];
    out[c.id] = { spend: s, revenue: s * ws.cfg.platformRoas[c.id], roas: ws.cfg.platformRoas[c.id] };
  }
  return out;
}

// The demo's client workspaces (all made up)
export const WORKSPACES = [
  {
    id: "lumen", name: "Lumen & Oak", category: "DTC home goods", status: "Test complete",
    testName: "Fall 2026 channel test",
    objective: "Measure the incremental return of Meta, non-brand search and TikTok, and set how each channel's budget moves in Q4.",
    seed: 457, startDate: "2024-09-16", testStart: "2026-09-14", testDays: 28,
    baseline: 190000, growth: 0.15,
    spend: { meta: 18000, google: 9000, tiktok: 7000 },
    truth: { meta: 2.4, google: 1.2, tiktok: 0.6 },
    platformRoas: { meta: 3.9, google: 5.5, tiktok: 2.8 },
    margin: 0.65, marketsPerCell: 6,
    // saved output of matchMarkets() for this seed, so the app opens instantly
    cells: { meta: [10, 22, 19, 34, 44, 40], google: [13, 20, 26, 37, 53, 47], tiktok: [9, 23, 27, 45, 39, 57] }
  },
  {
    id: "tidewell", name: "Tidewell Nutrition", category: "DTC supplements", status: "Test complete",
    testName: "Fall 2026 channel test",
    objective: "Check whether TikTok's rise in platform-reported sales is real, and confirm Meta and non-brand search still pay back before the January push.",
    seed: 1207, startDate: "2024-09-16", testStart: "2026-09-14", testDays: 28,
    baseline: 120000, growth: 0.25,
    spend: { meta: 14000, google: 5000, tiktok: 9000 },
    truth: { meta: 1.7, google: 2.1, tiktok: 1.4 },
    platformRoas: { meta: 3.1, google: 6.2, tiktok: 3.3 },
    margin: 0.7, marketsPerCell: 6,
    cells: { meta: [9, 14, 23, 36, 52, 47], google: [11, 15, 31, 42, 49, 54], tiktok: [12, 13, 34, 33, 45, 57] }
  }
];
