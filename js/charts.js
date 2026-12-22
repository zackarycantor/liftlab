// Small hand-rolled SVG charts. No libraries, so the demo loads fast and works offline.
const NS = "http://www.w3.org/2000/svg";
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function niceTicks(lo, hi, n = 5) {
  const span = hi - lo || 1, step0 = span / n;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}
const shortDate = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * Time series with an optional shaded window and a hover readout.
 * opts: { dates, series: [{label, values, color, dash, width}], shadeFrom, shadeLabel, yFmt, height }
 */
export function lineChart(opts) {
  const { dates, series, shadeFrom = null, shadeLabel = "", yFmt = (v) => v, height = 280, zero = false, endRange = null } = opts;
  const W = 760, H = height, m = { l: 64, r: 16, t: 18, b: 30 };
  const n = dates.length;
  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (const v of s.values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (endRange) { lo = Math.min(lo, endRange.lo); hi = Math.max(hi, endRange.hi); }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const x = (i) => m.l + (i / (n - 1)) * (W - m.l - m.r);
  const y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
  const yt = niceTicks(lo, hi, 4);
  const step = Math.max(1, Math.round(n / 6));
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(series.map(s => s.label).join(" vs "))}">`;
  if (shadeFrom != null) {
    svg += `<rect x="${x(shadeFrom)}" y="${m.t}" width="${x(n - 1) - x(shadeFrom)}" height="${H - m.t - m.b}" class="shade"/>`;
    svg += `<text x="${x(shadeFrom) + 6}" y="${m.t + 14}" class="shade-label">${esc(shadeLabel)}</text>`;
  }
  for (const v of yt) svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${m.l - 8}" y="${y(v) + 4}" class="tick" text-anchor="end">${esc(yFmt(v))}</text>`;
  for (let i = 0; i < n; i += step) svg += `<text x="${x(i)}" y="${H - 8}" class="tick" text-anchor="middle">${shortDate(dates[i])}</text>`;
  for (const s of series) {
    const d = s.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
    svg += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""} stroke-linejoin="round"/>`;
  }
  if (zero) svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" class="zero"/>`;
  if (endRange) {
    const ex = x(n - 1) - 10, c = endRange.color || "#20204A";
    svg += `<line x1="${ex}" x2="${ex}" y1="${y(endRange.lo)}" y2="${y(endRange.hi)}" stroke="${c}" stroke-width="3" stroke-linecap="round" opacity=".55"/>`;
    for (const v of [endRange.lo, endRange.hi]) svg += `<line x1="${ex - 6}" x2="${ex + 6}" y1="${y(v)}" y2="${y(v)}" stroke="${c}" stroke-width="2" opacity=".55"/>`;
    if (endRange.label) svg += `<text x="${ex - 10}" y="${y(endRange.hi) - 6}" class="tick" text-anchor="end">${esc(endRange.label)}</text>`;
  }
  svg += `<line class="hover-line" y1="${m.t}" y2="${H - m.b}" x1="0" x2="0" visibility="hidden"/>`;
  svg += `<rect class="hover-capture" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/>`;
  svg += `</svg>`;
  const legend = `<div class="legend">${series.map(s => `<span><i style="background:${s.color}${s.dash ? ";opacity:.75" : ""}"></i>${esc(s.label)}</span>`).join("")}</div>`;

  const wrap = document.createElement("div");
  wrap.className = "chart-wrap";
  wrap.innerHTML = legend + svg + `<div class="tooltip" hidden></div>`;
  const el = wrap.querySelector("svg"), tip = wrap.querySelector(".tooltip"), line = wrap.querySelector(".hover-line");
  const cap = wrap.querySelector(".hover-capture");
  cap.addEventListener("mousemove", (ev) => {
    const r = el.getBoundingClientRect();
    const px = (ev.clientX - r.left) / r.width * W;
    const i = Math.max(0, Math.min(n - 1, Math.round((px - m.l) / (W - m.l - m.r) * (n - 1))));
    line.setAttribute("x1", x(i)); line.setAttribute("x2", x(i)); line.setAttribute("visibility", "visible");
    tip.hidden = false;
    tip.innerHTML = `<b>${shortDate(dates[i])}</b>` + series.map(s => `<div><i style="background:${s.color}"></i>${esc(s.label)}: ${esc(yFmt(s.values[i]))}</div>`).join("");
    const left = x(i) / W * r.width;
    tip.style.left = Math.min(left + 12, r.width - 190) + "px";
    tip.style.top = "36px";
  });
  cap.addEventListener("mouseleave", () => { tip.hidden = true; line.setAttribute("visibility", "hidden"); });
  return wrap;
}

/**
 * Distribution of return per dollar, with the 90% range shaded and breakeven marked.
 * opts: { values, lo, hi, est, breakeven, color, fmt }
 */
export function histogram(opts) {
  const { values, lo, hi, est, breakeven, color = "#3860BE", fmt = (v) => v.toFixed(2) } = opts;
  const W = 520, H = 200, m = { l: 14, r: 14, t: 10, b: 30 };
  let a = Math.min(...values, breakeven, lo), b = Math.max(...values, breakeven, hi);
  const pad = (b - a) * 0.06; a -= pad; b += pad;
  const nb = values.length > 500 ? 40 : 16;
  const bins = new Array(nb).fill(0);
  for (const v of values) bins[Math.min(nb - 1, Math.floor((v - a) / (b - a) * nb))]++;
  const maxB = Math.max(...bins);
  const x = (v) => m.l + (v - a) / (b - a) * (W - m.l - m.r);
  const bw = (W - m.l - m.r) / nb;
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Distribution of return per dollar">`;
  svg += `<rect x="${x(lo)}" y="${m.t}" width="${x(hi) - x(lo)}" height="${H - m.t - m.b}" class="shade"/>`;
  bins.forEach((c, i) => {
    const h = c / maxB * (H - m.t - m.b);
    const mid = a + (i + 0.5) / nb * (b - a);
    svg += `<rect x="${m.l + i * bw + 1}" y="${H - m.b - h}" width="${bw - 2}" height="${h}" rx="2" fill="${color}" opacity="${mid >= breakeven ? 0.95 : 0.4}"/>`;
  });
  svg += `<line x1="${x(breakeven)}" x2="${x(breakeven)}" y1="${m.t}" y2="${H - m.b}" class="ref ref-be"/>`;
  svg += `<line x1="${x(est)}" x2="${x(est)}" y1="${m.t}" y2="${H - m.b}" class="ref ref-est"/>`;
  for (const v of niceTicks(a, b, 6)) svg += `<text x="${x(v)}" y="${H - 9}" class="tick" text-anchor="middle">$${v.toFixed(v % 1 ? 1 : 0)}</text>`;
  svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}" class="axis"/>`;
  svg += `</svg>`;
  const legend = `<div class="legend"><span><i style="background:var(--navy-2)"></i>Estimate ${fmt(est)}</span><span><i class="shade-key"></i>90% range ${fmt(lo)} to ${fmt(hi)}</span><span><i class="dash"></i>Breakeven ${fmt(breakeven)}</span></div>`;
  return legend + svg;
}

/**
 * One row per item: an estimate with its range, plus optional markers.
 * rows: [{label, sub, est, lo, hi, color, claim, truth}]
 * opts: { refs: [{x, label}], showTruth, fmt }
 */
export function rangePlot(rows, opts = {}) {
  const { refs = [], showTruth = false, fmt = (v) => "$" + v.toFixed(2), rowH = 46 } = opts;
  const W = 760, m = { l: 150, r: 30, t: 30, b: 30 };
  const H = m.t + m.b + rows.length * rowH;
  const all = rows.flatMap(r => [r.lo, r.hi, r.est, r.claim ?? r.est, showTruth ? r.truth ?? r.est : r.est]).concat(refs.map(r => r.x), 0);
  let a = Math.min(...all), b = Math.max(...all);
  const pad = (b - a) * 0.06; a -= pad; b += pad;
  const x = (v) => m.l + (v - a) / (b - a) * (W - m.l - m.r);
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Estimates with ranges">`;
  for (const v of niceTicks(a, b, 7)) svg += `<line x1="${x(v)}" x2="${x(v)}" y1="${m.t - 6}" y2="${H - m.b}" class="grid"/><text x="${x(v)}" y="${H - 10}" class="tick" text-anchor="middle">${fmt(v)}</text>`;
  for (const r of refs) svg += `<line x1="${x(r.x)}" x2="${x(r.x)}" y1="${m.t - 10}" y2="${H - m.b}" class="ref ref-be"/><text x="${x(r.x)}" y="${m.t - 14}" class="ref-label" text-anchor="middle">${esc(r.label)}</text>`;
  rows.forEach((r, i) => {
    const cy = m.t + i * rowH + rowH / 2;
    svg += `<text x="${m.l - 12}" y="${cy - (r.sub ? 2 : -4)}" text-anchor="end" class="row-label">${esc(r.label)}</text>`;
    if (r.sub) svg += `<text x="${m.l - 12}" y="${cy + 13}" text-anchor="end" class="row-sub">${esc(r.sub)}</text>`;
    if (r.claim != null) svg += `<path d="M${x(r.claim)},${cy - 7}l7,7l-7,7l-7,-7z" class="claim"><title>Platform claims ${fmt(r.claim)}</title></path>`;
    if (r.claim != null && r.claim > r.hi) svg += `<line x1="${x(r.hi) + 6}" x2="${x(r.claim) - 9}" y1="${cy}" y2="${cy}" class="claim-gap"/>`;
    svg += `<line x1="${x(r.lo)}" x2="${x(r.hi)}" y1="${cy}" y2="${cy}" stroke="${r.color}" stroke-width="6" stroke-linecap="round" opacity=".35"/>`;
    svg += `<circle cx="${x(r.est)}" cy="${cy}" r="6.5" fill="${r.color}" stroke="#fff" stroke-width="2"><title>${fmt(r.est)} (90% range ${fmt(r.lo)} to ${fmt(r.hi)})</title></circle>`;
    if (showTruth && r.truth != null) svg += `<line x1="${x(r.truth)}" x2="${x(r.truth)}" y1="${cy - 12}" y2="${cy + 12}" class="truth"><title>True value ${fmt(r.truth)}</title></line>`;
  });
  svg += `</svg>`;
  return svg;
}

/** Horizontal bars, one per row. rows: [{label, value, color, note}] */
export function barList(rows, { fmt = (v) => v, max = null } = {}) {
  const top = max ?? Math.max(...rows.map(r => r.value));
  return `<div class="barlist">${rows.map(r => `
    <div class="barrow"><span class="bl-label">${esc(r.label)}</span>
      <span class="bl-track"><span class="bl-fill" style="width:${Math.max(1, r.value / top * 100)}%;background:${r.color}"></span></span>
      <span class="bl-val">${esc(fmt(r.value))}</span></div>`).join("")}</div>`;
}

// ---------- market map: one bubble per market at its metro location, sized by share of sales ----------
// Albers equal-area conic (standard parallels 29.5° and 45.5°), the usual projection for US maps.
const US_OUTLINE = [[-124.7,48.4],[-122.8,49.0],[-95.2,49.0],[-95.2,49.4],[-94.8,48.7],[-89.6,48.0],[-84.6,46.5],[-82.4,43.0],
  [-83.1,42.0],[-78.9,42.9],[-79.0,43.3],[-76.3,43.6],[-76.2,44.2],[-74.7,45.0],[-71.5,45.0],[-70.9,45.3],[-69.2,47.4],[-67.8,47.1],
  [-67.8,45.7],[-67.0,44.8],[-68.8,44.3],[-70.6,43.1],[-70.8,42.0],[-70.0,41.8],[-71.9,41.3],[-73.9,40.6],[-74.0,40.0],[-74.9,38.9],
  [-75.5,38.6],[-75.9,37.2],[-76.3,36.9],[-75.5,35.3],[-76.6,34.7],[-77.9,33.9],[-79.2,33.2],[-80.9,32.0],[-81.4,30.7],[-81.0,29.2],
  [-80.0,26.8],[-80.4,25.2],[-81.1,25.1],[-81.8,26.1],[-82.7,27.7],[-82.8,29.2],[-84.0,30.1],[-85.4,29.7],[-86.5,30.4],[-88.0,30.3],
  [-89.6,30.2],[-89.4,29.0],[-90.5,29.1],[-92.0,29.6],[-93.8,29.7],[-95.0,29.2],[-96.6,28.0],[-97.4,27.0],[-97.2,25.9],[-99.1,26.4],
  [-99.5,27.5],[-100.3,28.3],[-101.4,29.8],[-102.4,29.8],[-103.2,29.0],[-104.5,29.6],[-106.5,31.8],[-108.2,31.8],[-108.2,31.3],
  [-111.1,31.3],[-114.8,32.5],[-117.1,32.5],[-117.3,33.1],[-118.5,34.0],[-120.6,34.6],[-121.9,36.6],[-122.5,37.7],[-123.7,38.9],
  [-124.2,40.4],[-124.2,42.0],[-124.5,43.0],[-123.9,46.2],[-124.7,48.4]];
function albers([lon, lat]) {
  const r = Math.PI / 180, p1 = 29.5 * r, p2 = 45.5 * r, p0 = 37.5 * r, l0 = -96 * r;
  const n = (Math.sin(p1) + Math.sin(p2)) / 2, C = Math.cos(p1) ** 2 + 2 * n * Math.sin(p1);
  const rho0 = Math.sqrt(C - 2 * n * Math.sin(p0)) / n;
  const th = n * (lon * r - l0), rho = Math.sqrt(C - 2 * n * Math.sin(lat * r)) / n;
  return [rho * Math.sin(th), rho0 - rho * Math.cos(th)];
}
export function bubbleMap(markets, { colorOf, labelOf, W = 760, H = 440 } = {}) {
  const outline = US_OUTLINE.map(albers);
  const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = 16, k = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
  const px = ([x, y]) => [pad + (x - x0) * k, H - pad - (y - y0) * k];
  const path = outline.map((p, i) => { const [a, b] = px(p); return `${i ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`; }).join("") + "Z";
  const dots = [...markets].sort((a, b) => b.share - a.share).map(m => {
    const [cx, cy] = px(albers([m.lon, m.lat]));
    const rad = 3 + 52 * Math.sqrt(m.share);
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rad.toFixed(1)}" fill="${colorOf(m)}" class="mkt-dot${m.group === "control" ? " ctl" : ""}"><title>${esc(labelOf(m))}</title></circle>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" class="chart us-map" role="img" aria-label="Map of test and control markets"><path d="${path}" class="us-land"/>${dots}</svg>`;
}
