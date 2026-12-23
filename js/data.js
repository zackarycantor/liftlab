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
    // what the test informs, from fixed fields picked at the Plan step (comparable across clients)
    decision: { type: "Budget reallocation", kpi: "sales of record (Shopify)", due: "2026-10-23", dueFor: "Q4 media plan" },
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
    decision: { type: "Budget reallocation", kpi: "sales of record (Shopify)", due: "2026-11-06", dueFor: "January media plan" },
    seed: 1207, startDate: "2024-09-16", testStart: "2026-09-14", testDays: 28,
    baseline: 120000, growth: 0.25,
    spend: { meta: 14000, google: 5000, tiktok: 9000 },
    truth: { meta: 1.7, google: 2.1, tiktok: 1.4 },
    platformRoas: { meta: 3.1, google: 6.2, tiktok: 3.3 },
    margin: 0.7, marketsPerCell: 6,
    cells: { meta: [9, 14, 23, 36, 52, 47], google: [11, 15, 31, 42, 49, 54], tiktok: [12, 13, 34, 33, 45, 57] }
  }
];

// Approximate metro locations [lat, lon], for the market map
export const MARKET_COORDS = {
  "New York": [40.71, -74.01], "Los Angeles": [34.05, -118.24], "Chicago": [41.88, -87.63], "Philadelphia": [39.95, -75.17],
  "Dallas-Ft. Worth": [32.78, -96.8], "Houston": [29.76, -95.37], "Atlanta": [33.75, -84.39], "Washington DC": [38.91, -77.04],
  "Boston": [42.36, -71.06], "San Francisco": [37.77, -122.42], "Phoenix": [33.45, -112.07], "Seattle": [47.61, -122.33],
  "Tampa": [27.95, -82.46], "Minneapolis": [44.98, -93.27], "Detroit": [42.33, -83.05], "Denver": [39.74, -104.99],
  "Orlando": [28.54, -81.38], "Miami": [25.76, -80.19], "Cleveland": [41.5, -81.69], "Sacramento": [38.58, -121.49],
  "Charlotte": [35.23, -80.84], "Portland": [45.52, -122.68], "Raleigh-Durham": [35.78, -78.64], "St. Louis": [38.63, -90.2],
  "Indianapolis": [39.77, -86.16], "Pittsburgh": [40.44, -79.99], "Nashville": [36.16, -86.78], "Baltimore": [39.29, -76.61],
  "Salt Lake City": [40.76, -111.89], "San Diego": [32.72, -117.16], "San Antonio": [29.42, -98.49], "Hartford": [41.76, -72.69],
  "Kansas City": [39.1, -94.58], "Columbus": [39.96, -83.0], "Austin": [30.27, -97.74], "Cincinnati": [39.1, -84.51],
  "Milwaukee": [43.04, -87.91], "Greenville-Spartanburg": [34.85, -82.4], "West Palm Beach": [26.72, -80.05],
  "Las Vegas": [36.17, -115.14], "Jacksonville": [30.33, -81.66], "Grand Rapids": [42.96, -85.67], "Harrisburg": [40.27, -76.88],
  "Birmingham": [33.52, -86.8], "Norfolk": [36.85, -76.29], "Oklahoma City": [35.47, -97.52], "Greensboro": [36.07, -79.79],
  "Albuquerque": [35.08, -106.65], "Louisville": [38.25, -85.76], "New Orleans": [29.95, -90.07], "Memphis": [35.15, -90.05],
  "Buffalo": [42.89, -78.88], "Providence": [41.82, -71.41], "Fresno": [36.74, -119.79], "Richmond": [37.54, -77.44],
  "Wilkes-Barre": [41.25, -75.88], "Little Rock": [34.75, -92.29], "Tulsa": [36.15, -95.99], "Knoxville": [35.96, -83.92],
  "Spokane": [47.66, -117.43]
};
