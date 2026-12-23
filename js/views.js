// Screens for the geo lift tool. Each view gets ctx = { el, wsId, page, arg, alive(), rerender() }.
import { WORKSPACES } from "./data.js";
import {
  S, save, CH, CHANNEL_IDS, METHODS, marginFor, esc, money, roi, pct, prob, longDate, shortDate,
  badge, chDot, loading, pageHead, stat, tabs, download
} from "./ui.js";
import { getOverview, getPower, getRead, withMargin, withConsensus } from "./api.js";
import { lineChart, histogram, rangePlot, barList, marketMap } from "./charts.js";
import { MAP } from "./mapdata.js";

const STEPS = [
  { id: "match", num: "01", label: "Match markets" },
  { id: "plan", num: "02", label: "Plan the test" },
  { id: "read", num: "03", label: "Read the lift" },
  { id: "explain", num: "04", label: "Readout" },
  { id: "call", num: "05", label: "Make the call" }
];
const budgetOverrides = {};

// ---------- shared pieces ----------
function stepper(ctx) {
  return `<ol class="stepper">${STEPS.map(s => `<li class="${s.id === ctx.page ? "on" : ""}"><a href="#/w/${ctx.wsId}/${s.id}"><span>${s.num}</span>${s.label}</a></li>`).join("")}</ol>`;
}
function stepFooter(ctx) {
  const i = STEPS.findIndex(s => s.id === ctx.page);
  const prev = i > 0 ? STEPS[i - 1] : null, next = i < STEPS.length - 1 ? STEPS[i + 1] : null;
  return `<div class="step-footer">
    ${prev ? `<a class="btn ghost" href="#/w/${ctx.wsId}/${prev.id}">← ${prev.num} ${prev.label}</a>` : `<a class="btn ghost" href="#/w/${ctx.wsId}/overview">← Results dashboard</a>`}
    ${next ? `<a class="btn primary" href="#/w/${ctx.wsId}/${next.id}">${next.num} ${next.label} →</a>` : `<a class="btn primary" href="#/w/${ctx.wsId}/compare">Compare methods →</a>`}
  </div>`;
}

// Wait for the channel reads, showing which ones are done. With consensus on (the default),
// both methods are read and a channel whose two calls differ is set to Hold.
async function loadReads(ctx, slot, method = S.method, { consensus = true } = {}) {
  const other = method === "sc" ? "bayes" : "sc";
  const ps = CHANNEL_IDS.map(c => getRead(ctx.wsId, c, method));
  const po = consensus ? CHANNEL_IDS.map(c => getRead(ctx.wsId, c, other)) : [];
  const left = Object.fromEntries(CHANNEL_IDS.map(c => [c, consensus ? 2 : 1]));
  const draw = () => {
    if (!ctx.alive() || !slot.isConnected) return;
    slot.innerHTML = `<div class="loading-list"><div class="loading-title"><span class="spinner"></span>${consensus ? "Reading the test with both methods" : `Reading the test with ${esc(METHODS[method].toLowerCase())}`}</div>
      ${CHANNEL_IDS.map(c => `<div class="${left[c] ? "" : "ok"}">${left[c] ? "…" : "✓"} ${CH[c].name} cell</div>`).join("")}
      <p class="fine">Everything runs in your browser. The synthetic control read refits on about 70 past windows to size its range, so the first load for a client takes a few seconds. After that it is instant.</p></div>`;
  };
  draw();
  [ps, po].forEach(list => list.forEach((p, i) => p.then(() => { left[CHANNEL_IDS[i]]--; draw(); })));
  const [reads, others] = await Promise.all([Promise.all(ps), Promise.all(po)]);
  const m = marginFor(ctx.wsId);
  const own = reads.map(r => withMargin(r, m));
  if (!consensus) return own;
  return own.map((r, i) => withConsensus(r, withMargin(others[i], m), method));
}

// The client's decision rule. One preset in the demo; Growth and Efficiency are on the roadmap.
const ruleTag = `<span class="pill">Balanced · set at onboarding</span>`;
const ruleList = `<ul class="rule-list">
  <li><b>Breakeven</b> is 1 ÷ contribution margin.</li>
  <li><b>Scale</b> when both methods give at least an 80% chance the channel clears breakeven.</li>
  <li><b>Cut</b> when both methods give it a 20% chance or less.</li>
  <li><b>Hold</b> in every other case, including when the two methods land on different calls.</li>
</ul>`;

// Small note under a call when the two methods split.
const splitNote = (r) => r.agree === false
  ? `<div class="split-note">Methods split: synthetic control ${esc((S.method === "sc" ? r.methodCall : r.otherCall).toLowerCase())}, Bayesian ${esc((S.method === "sc" ? r.otherCall : r.methodCall).toLowerCase())}</div>` : "";

function marginControl(ctx) {
  const m = marginFor(ctx.wsId);
  return `<div class="margin-box">
    <div class="margin-label">Contribution margin</div>
    <div class="margin-fixed"><b>${Math.round(m * 100)}%</b> <span class="pill">confirmed at plan</span></div>
    <div class="margin-be">Breakeven: <b>${roi(1 / m)}</b> in sales per $1 of media</div>
    <p class="fine">Confirmed with the client's finance team and locked at the Plan step, with the decision rule, so the bar can't move after the results are in. A channel pays for itself when each $1 brings back at least 1 ÷ margin in sales.</p>
  </div>`;
}
function wireMargin() {}

// Each call moves its own channel, so a Scale is funded on its own evidence and a Cut is a saving.
// Steps: Scale up to +25% (the test measured returns at current spend, so increases go in smaller
// steps), Cut -50% (keeps the channel measurable), Hold flat. The total budget follows from the calls.
const STEP = { Scale: 0.25, Hold: 0, Cut: -0.5 };
function budgetPlan(ov, reads, wsId) {
  const spend = ov.monthlySpend;
  const edits = budgetOverrides[wsId] || {};
  const margin = marginFor(wsId);
  const rows = reads.map(r => {
    const rec = STEP[r.call];
    const change = r.channel in edits ? edits[r.channel] : rec;
    const now = spend[r.channel], next = now * (1 + change), delta = next - now;
    const ends = [delta * r.iroasLo, delta * r.iroasHi];
    const flag = change > 0.25 ? "Beyond the tested range: the test measured returns at current spend."
      : (change > 0 && r.call !== "Scale") ? `An increase goes against the ${r.call.toLowerCase()} call.`
      : (change < 0 && r.call === "Scale") ? "A cut goes against the scale call." : "";
    return { r, now, rec, change, edited: r.channel in edits && Math.abs(change - rec) > 1e-9, flag, next, delta,
      deltaSales: delta * r.iroas, salesLo: Math.min(...ends), salesHi: Math.max(...ends) };
  });
  const t = rows.reduce((a, x) => ({ now: a.now + x.now, next: a.next + x.next, delta: a.delta + x.delta, deltaSales: a.deltaSales + x.deltaSales }), { now: 0, next: 0, delta: 0, deltaSales: 0 });
  t.contribution = t.deltaSales * margin - t.delta;
  // phased in: a third of the change in month one, two thirds in month two, all of it in month three
  t.quarter = t.contribution * (1 / 3 + 2 / 3 + 1);
  return { rows, total: t, margin };
}
const signed = (v) => (v >= 0 ? "+" : "−") + money(Math.abs(v));

function platformVsTest(ov, reads) {
  return rangePlot(reads.map(r => ({
    label: CH[r.channel].name, sub: CH[r.channel].note, est: r.iroas, lo: r.iroasLo, hi: r.iroasHi,
    color: CH[r.channel].color, claim: ov.platformRoas[r.channel]
  })), { refs: [{ x: reads[0].breakeven, label: `breakeven ${roi(reads[0].breakeven)}` }] });
}
const pvtLegend = `<div class="legend"><span><i class="dia"></i>Platform's own report</span><span><i style="background:#20204A"></i>Test result, with 90% range</span><span><i class="dash"></i>Breakeven</span></div>`;

// ---------- workspaces (client list) ----------
export function workspacesView(ctx) {
  ctx.el.innerHTML = pageHead("Workspaces", "Your clients", "Each client gets its own workspace: its data connections, its tests and its results. Pick one to open.") + `
    <div class="ws-grid">
      ${WORKSPACES.map(w => `<a class="ws-card" href="#/w/${w.id}/overview">
        <div class="ws-top"><span class="ws-initials">${esc(w.name.split(" ").filter(x => /[A-Z]/.test(x[0])).map(x => x[0]).join("").slice(0, 2))}</span><span class="pill ok">${esc(w.status)}</span></div>
        <h3>${esc(w.name)}</h3><p>${esc(w.category)} · Meta, Google, TikTok</p>
        <div class="ws-meta">1 test complete · ${esc(w.testName)}, ${shortDate(w.testStart)} + ${w.testDays} days</div>
      </a>`).join("")}
      <div class="ws-card add" title="Mocked in the demo"><div class="plus">＋</div><h3>New client</h3><p>Connect ad accounts, a store and analytics. Mocked in this demo.</p></div>
    </div>`;
}

// ---------- results dashboard ----------
export async function overviewView(ctx) {
  const { el, wsId } = ctx;
  el.innerHTML = loading("Loading workspace…");
  const ov = await getOverview(wsId);
  if (!ctx.alive()) return;
  const inTest = CHANNEL_IDS.reduce((s, c) => s + ov.cells[c].ids.length, 0);
  el.innerHTML = pageHead(`${ov.category} · ${ov.testName}`, ov.name, "", { meta: [
    `<span class="pill ok">${esc(ov.status)}</span>`, `${longDate(ov.testStart)} to ${longDate(ov.testEnd)}`, `${ov.testDays} days`,
    `primary read <b>synthetic control</b>`, `decision rule <a href="#/w/${wsId}/plan"><b>Balanced</b></a>`] }) + `
    <div class="stats">
      ${stat("Markets in the test", `${inTest} of ${ov.nMarkets}`, `3 cells of ${ov.cells.meta.ids.length}, one channel dark per cell`)}
      ${stat("Control pool", `${ov.controlCount} markets`, "all channels on, shared by every cell")}
      ${stat("Pre-launch match", `±${pct(ov.worstFit)}`, "daily tracking error, worst cell")}
      ${stat("Breakeven", `${roi(1 / marginFor(wsId))} per $1`, `at a ${Math.round(marginFor(wsId) * 100)}% contribution margin`)}
    </div>
    <div id="results"></div>`;
  const slot = el.querySelector("#results");
  const reads = await loadReads(ctx, slot);
  if (!ctx.alive()) return;
  const plan = budgetPlan(ov, reads, wsId);
  slot.innerHTML = `
    <h2 class="section">Results by channel</h2>
    <div class="grid3">${reads.map(r => channelCard(r, ov, wsId)).join("")}</div>
    <div class="card">
      <div class="card-head"><h3>Platform-reported vs. measured return</h3><a href="#/w/${wsId}/explain" class="more">Readout →</a></div>
      <p class="muted">Return per $1 of media. Each platform's dashboard counts every sale it touched. The test counts only the sales that disappeared when the channel went dark.</p>
      ${pvtLegend}${platformVsTest(ov, reads)}
    </div>
    <div class="grid2">
      <div class="card">
        <div class="card-head"><h3>Budget move for next quarter</h3><a href="#/w/${wsId}/call" class="more">Make the call →</a></div>
        ${barList(plan.rows.map(x => ({ label: `${CH[x.r.channel].name}  ${x.change > 0 ? "+" : ""}${pct(x.change, 0)}`, value: x.next, color: CH[x.r.channel].color })), { fmt: v => money(v) + "/mo" })}
        <div class="impact"><div><span>Total budget</span><b>${Math.abs(plan.total.delta) < 1 ? "Flat" : signed(plan.total.delta) + "/mo (" + (plan.total.delta > 0 ? "+" : "") + pct(plan.total.delta / plan.total.now, 0) + ")"}</b></div>
          <div><span>Expected sales change</span><b>${plan.total.deltaSales >= 0 ? "+" : ""}${money(plan.total.deltaSales)}/mo</b></div>
          <div><span>Expected contribution change</span><b>${plan.total.contribution >= 0 ? "+" : ""}${money(plan.total.contribution)}/mo</b></div></div>
        <p class="fine">Each call moves its own channel: Scale up to +25%, Cut −50%, Hold flat, so the total budget can rise or fall. Assumes the next dollar works like the average dollar in the test. Returns usually fall as spend rises, so scale in steps and recheck.</p>
      </div>
      <div class="card">${marginControl(ctx)}</div>
    </div>`;
  wireMargin(ctx);
}

function channelCard(r, ov, wsId) {
  const ch = CH[r.channel];
  return `<a class="ch-card" href="#/w/${wsId}/read/${r.channel}" style="--ch:${ch.color}">
    <div class="ch-head"><div><div class="ch-name">${ch.name}</div><div class="ch-note">${ch.note}</div></div>${badge(r.call)}</div>
    <div class="ch-big">${roi(r.iroas)}<span>sales per $1</span></div>
    <div class="ch-range">90% range ${roi(r.iroasLo)} to ${roi(r.iroasHi)}</div>
    <dl class="ch-dl">
      <div><dt>Platform claims</dt><dd>${roi(ov.platformRoas[r.channel])}</dd></div>
      <div><dt>Clears breakeven</dt><dd>${prob(r.probAbove)} chance</dd></div>
      <div><dt>Sales lost while dark</dt><dd>${pct(r.liftPct)}</dd></div>
      <div><dt>Second read</dt><dd>${r.agree === false ? "Splits" : "Agrees"}</dd></div>
    </dl>
    ${splitNote(r)}
    <p class="ch-why">${esc(r.why)}</p>
  </a>`;
}

// ---------- 01 match markets ----------
export async function matchView(ctx) {
  const { el, wsId } = ctx;
  el.innerHTML = stepper(ctx) + loading("Loading markets…");
  const ov = await getOverview(wsId);
  if (!ctx.alive()) return;
  const active = CHANNEL_IDS.includes(ctx.arg) ? ctx.arg : "meta";
  const groupColor = (g) => g === "control" ? "#B9B8CB" : CH[g].color;
  const sorted = [...ov.markets].sort((a, b) => b.share - a.share);
  el.innerHTML = stepper(ctx) + pageHead("Step 01", "Match markets",
    `Split the country into one test cell per channel and a shared control pool, so every cell has a fair comparison. Matching uses the ${Math.round((Date.parse(ov.testStart) - Date.parse(ov.fitStart)) / 864e5 / 7)} weeks of daily sales before launch.`) + `
    <div class="card">
      <div class="card-head"><h3>${ov.nMarkets} markets, test cells and control</h3>
        <div class="legend">${CHANNEL_IDS.map(c => `<span><i style="background:${CH[c].color}"></i>${CH[c].name} dark</span>`).join("")}<span><i style="background:#B9B8CB"></i>Control (all channels on)</span><span><i style="background:#E1E0EB;border:1px solid #CFCEDD"></i>Not in the test</span></div></div>
      ${marketMap(MAP, sorted, {
        colorOf: m => groupColor(m.group),
        labelOf: m => `${m.name}: ${pct(m.share)} of sales · ${m.group === "control" ? (m.largest ? "control (largest markets stay in control)" : "control") : CH[m.group].name + " dark"}`
      })}
      <p class="fine">Hover a market for its name and share; dots are sized by share of sales. The palest areas, Alaska and Hawaii included, are outside the 60 markets in this test. The four largest markets always stay in control. They are expensive to go dark in and have no good match. Market areas are approximate: each county joins the nearest of the 60 metros within about 150 miles. They are not Nielsen DMA boundaries. County shapes: US Census via us-atlas.</p>
    </div>
    <div class="grid3">${CHANNEL_IDS.map(c => {
      const cell = ov.cells[c];
      return `<div class="card cell-card" style="--ch:${CH[c].color}">
        <div class="cell-head">${chDot(c)}<b>${CH[c].name} cell</b><span class="muted">${CH[c].note}</span></div>
        <div class="cell-stats"><div><span>Share of sales</span><b>${pct(cell.salesShare)}</b></div><div><span>Pre-launch error</span><b>±${pct(cell.preFitMape)}</b></div></div>
        <div class="cell-markets">${cell.names.map(n => `<span>${esc(n)}</span>`).join("")}</div>
      </div>`;
    }).join("")}</div>
    <div class="card">
      <div class="card-head"><h3>How well each cell's synthetic match tracked it before launch</h3>
        ${tabs(CHANNEL_IDS.map(c => ({ id: c, html: `${chDot(c)}${CH[c].name}` })), active)}</div>
      <p class="muted">Weekly sales in the test cell vs. a weighted blend of control markets fitted to the same weeks. If the blend tracks the cell closely before launch, it is a credible stand-in for what the cell would have done without the test.</p>
      <div id="fit-chart"></div>
    </div>
    <div class="card how">
      <h3>How the split was chosen</h3>
      <ol>
        <li>Rank the eligible markets by size and group them in blocks of three, so each cell gets one market from each block. That keeps the cells balanced on size.</li>
        <li>Deal the blocks out at random 80 times. For each deal, fit a synthetic control for every cell on the pre-launch weeks.</li>
        <li>Keep the deal whose <i>worst</i> cell tracks best. One poorly matched cell would weaken the whole test.</li>
      </ol>
      <p class="fine">A cell goes dark on only its own channel, and the other two channels keep running there, so each cell isolates one channel against the same control pool.</p>
    </div>` + stepFooter(ctx);
  const drawFit = (c) => {
    const pts = ov.cells[c].chart, wk = [];
    for (let i = pts.length % 7; i + 7 <= pts.length; i += 7) {
      let a = 0, s = 0; for (let k = 0; k < 7; k++) { a += pts[i + k].actual; s += pts[i + k].synthetic; }
      wk.push({ date: pts[i].date, a, s });
    }
    const box = el.querySelector("#fit-chart");
    box.innerHTML = "";
    box.appendChild(lineChart({
      dates: wk.map(w => w.date), yFmt: v => money(v),
      series: [
        { label: `${CH[c].name} cell (actual)`, values: wk.map(w => w.a), color: "#20204A", width: 2.4 },
        { label: "Synthetic match", values: wk.map(w => w.s), color: CH[c].color, dash: "6 4", width: 2.4 }
      ]
    }));
  };
  drawFit(active);
  el.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => {
    el.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("active", x === b));
    drawFit(b.dataset.tab);
  }));
}

// ---------- 02 plan the test ----------
// Fit check: a cell's synthetic match must track it within this daily error before launch,
// or synthetic control can't be the primary read for that cell. A demo setting.
const FIT_LIMIT = 0.05;
// What going dark costs in contribution, priced before launch at the two ends:
// the channel does nothing (spend saved, no sales lost) or the platform's own report is right.
function testCost(ov, power, days, margin) {
  let saved = 0, worst = 0;
  for (const c of CHANNEL_IDS) {
    const held = power[c].find(x => x.days === days).spendHeld;
    saved += held;
    worst += held * (ov.platformRoas[c] * margin - 1);
  }
  return `<div class="test-cost"><span>Expected cost of the test</span>
    <b>between a ${money(saved)} saving and a ${money(worst)} cost</b> in contribution
    <p class="fine">If the channels add nothing, going dark only saves the spend held back. If every platform's own report were right, the sales lost would outweigh the spend saved. Platforms usually overclaim, so the true cost should land inside this range.</p></div>`;
}

function readPlanCard(ov) {
  const fails = CHANNEL_IDS.filter(c => ov.cells[c].preFitMape > FIT_LIMIT);
  const status = fails.length
    ? `<span class="pill warn">Fit check failed: ${fails.map(c => CH[c].name).join(", ")}</span>`
    : `<span class="pill ok">Passed fit check</span>`;
  return `<div class="card">
      <div class="card-head"><h3>How the test will be read</h3>${status}</div>
      <p class="muted"><b>Primary read: synthetic control.</b> ${fails.length
        ? `Cells that failed are redrawn, or switched to a Bayesian primary read, before launch.`
        : `All ${CHANNEL_IDS.length} cells passed the pre-launch fit check (worst cell ±${pct(ov.worstFit)} a day, limit ±${pct(FIT_LIMIT)}).`}
        <b>Second read: Bayesian.</b> It can hold a call back, never push one forward.</p>
      <p class="fine">Set here before launch, with the decision rule. A cell the control markets can't match is redrawn first. If it still fails, the Bayesian model becomes its primary read.</p>
    </div>`;
}
export async function planView(ctx) {
  const { el, wsId } = ctx;
  el.innerHTML = stepper(ctx) + pageHead("Step 02", "Plan the test", "Which channel goes dark where, for how long, and the smallest effect the design can see.") + `<div id="plan-body">${loading("Running the power check on past weeks…")}</div>` + stepFooter(ctx);
  const [ov, power] = await Promise.all([getOverview(wsId), getPower(wsId)]);
  if (!ctx.alive()) return;
  const be = 1 / marginFor(wsId);
  const lengths = power.meta.map(p => p.days);
  const chosen = ov.testDays;
  el.querySelector("#plan-body").innerHTML = `
    <div class="card decision-card"><div class="card-head"><h3>Decision this test informs</h3><span class="pill">Set at plan</span></div>${decisionFields(ov)}
      <p class="fine">Fixed fields, so tests can be compared across clients. The decision type shapes the design: a budget reallocation tests every channel in scope with one cell each, and validating a single channel would put all the power into one larger cell.</p></div>
    <div class="card">
      <h3>Test design</h3>
      <table class="tbl">
        <thead><tr><th>Cell</th><th>Goes dark</th><th>Markets</th><th>Share of sales</th><th>Spend held back</th><th>Smallest visible drop</th></tr></thead>
        <tbody>${CHANNEL_IDS.map(c => {
          const p = power[c].find(x => x.days === chosen);
          return `<tr><td>${chDot(c)}${CH[c].name} cell</td><td>${CH[c].name} · ${CH[c].note}</td><td>${ov.cells[c].ids.length}</td><td>${pct(ov.cells[c].salesShare)}</td><td>${money(p.spendHeld)} over ${chosen} days</td><td>${pct(p.mdePct)} of cell sales</td></tr>`;
        }).join("")}</tbody>
      </table>
      ${testCost(ov, power, chosen, marginFor(wsId))}
      <p class="fine">Dates: ${longDate(ov.testStart)} to ${longDate(ov.testEnd)}. Only one channel is off in each cell. For Google, only non-brand search goes dark. Brand search mostly captures people already looking for the brand, so it stays on.</p>
      <p class="fine">Why ${chosen} days when a shorter test already clears the bar below: four full weeks covers weekly shopping patterns and paydays, gives purchases time to land, and narrows the range against breakeven. The cost is more spend held back.</p>
    </div>
    ${readPlanCard(ov)}
    <div class="card">
      <div class="card-head"><h3>Decision rule</h3>${ruleTag}</div>
      <p class="muted">Chosen with the client at onboarding and locked here, before launch, so the results can't change the bar they are judged against.</p>
      <p class="margin-line"><b>Contribution margin: ${Math.round(marginFor(wsId) * 100)}%</b>, confirmed with the client's finance team. Breakeven ${roi(be)} per $1.</p>
      <p class="margin-line"><b>Budget limit: none.</b> Each call moves its own channel, so the total can rise or fall. A client with a fixed budget sets that limit here, and the plan then moves money between channels inside it.</p>
      ${ruleList}
      <p class="fine">If the margin changes before the results are opened, finance confirms the new figure and it's logged here with the date. After the results are in, a new margin applies to the next test and budget cycle.</p>
      <p class="fine">Other presets on the roadmap: <b>Growth</b> (breakeven on customer lifetime value) and <b>Efficiency</b> (the same bar at 90% and 10%).</p>
    </div>
    <div class="card">
      <div class="card-head"><h3>What the test can detect, by length</h3><span class="muted">80% power, 90% confidence</span></div>
      <p class="muted">The first number is the smallest return the test can tell apart from zero. If a channel truly returns less, the test will usually read it as zero. The design works when this sits well below breakeven (${roi(be)}), so a channel that pays back can't hide in the noise.</p>
      <p class="muted">The second number is how wide the 90% range should be. A channel whose true return sits further than that from breakeven should get a Scale or Cut. One closer to breakeven will likely come back Hold.</p>
      <table class="tbl power">
        <thead><tr><th>Test length</th>${CHANNEL_IDS.map(c => `<th>${chDot(c)}${CH[c].name}</th>`).join("")}</tr></thead>
        <tbody>${lengths.map(L => `<tr class="${L === chosen ? "chosen" : ""}"><td>${L} days${L === chosen ? ` <span class="pill">chosen</span>` : ""}</td>${CHANNEL_IDS.map(c => {
          const p = power[c].find(x => x.days === L);
          const ok = p.minIroas <= be * 0.75;
          return `<td class="${ok ? "good" : "weak"}"><b>${roi(p.minIroas)}</b><span>${pct(p.mdePct)} drop</span><span class="rng">range ±${roi(p.rangeHalf)}</span></td>`;
        }).join("")}</tr>`).join("")}</tbody>
      </table>
      <div class="legend"><span><i class="sw good"></i>Can separate breakeven from zero</span><span><i class="sw weak"></i>Too close to breakeven to call</span></div>
      <p class="fine">A longer test doesn't always lower the first number. The further a read runs past the weeks the blend was fitted on, the more the blend drifts, and each figure comes from only ${power.meta[0].windows} past windows, so it carries some noise of its own. The range narrows as the test gets longer.</p>
    </div>
    <div class="grid3">${CHANNEL_IDS.map(c => {
      const p = power[c].find(x => x.days === chosen);
      return `<div class="card note-card" style="--ch:${CH[c].color}"><div class="cell-head">${chDot(c)}<b>${CH[c].name}</b></div>
        <p>At ${chosen} days the ${CH[c].name} cell can tell a return of <b>${roi(p.minIroas)}</b> per $1 or more apart from zero. ${p.minIroas < be ? `Breakeven is ${roi(be)}, so the test can tell a channel that does nothing from one that pays back.` : `That is above breakeven (${roi(be)}), so add markets or weeks before launching.`} Its range should be about <b>±${roi(p.rangeHalf)}</b>, so a true return within that distance of ${roi(be)} will likely come back Hold.</p></div>`;
    }).join("")}</div>
    <div class="card how">
      <h3>How the power check works</h3>
      <p>We pretend the test launched on each of ${power.meta[0].windows} past start dates when nothing changed, read each one the same way, and measure how far off the read is by chance. The smallest real drop that beats that noise in 80% of windows is the minimum detectable effect. It is converted to dollars of sales, then divided by the spend the cell holds back.</p>
    </div>`;
}

// ---------- 03 read the lift ----------
export async function readView(ctx) {
  const { el, wsId } = ctx;
  const c = CHANNEL_IDS.includes(ctx.arg) ? ctx.arg : "meta";
  el.innerHTML = stepper(ctx) + pageHead("Step 03", "Read the lift", `Compare what the dark markets sold with what they would have sold. Primary read: <b>synthetic control</b>, checked by a Bayesian second read.`) +
    tabs(CHANNEL_IDS.map(x => ({ id: x, html: `${chDot(x)}${CH[x].name} cell` })), c) + `<div id="read-body">${loading(`Reading the ${CH[c].name} cell…`)}</div>` + stepFooter(ctx);
  el.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => { location.hash = `#/w/${wsId}/read/${b.dataset.tab}`; }));
  const otherM = S.method === "sc" ? "bayes" : "sc";
  const [ov, raw, rawOther] = await Promise.all([getOverview(wsId), getRead(wsId, c, S.method), getRead(wsId, c, otherM)]);
  if (!ctx.alive()) return;
  const b = withMargin(rawOther, marginFor(wsId));
  const r = withConsensus(withMargin(raw, marginFor(wsId)), b, S.method);
  const body = el.querySelector("#read-body");
  const isSC = true;
  body.innerHTML = `
    <div class="read-headline card accent" style="--ch:${CH[c].color}">
      <div>${badge(r.call)}${splitNote(r)}</div>
      <p>${r.lostSales > 0 ? `Turning ${CH[c].name} off cost the cell <b>${pct(r.liftPct)}</b> of its sales.` : `Turning ${CH[c].name} off made no clear dent in the cell's sales.`} Each $1 of ${CH[c].name} was bringing back <b>${roi(r.iroas)}</b> (90% range ${roi(r.iroasLo)} to ${roi(r.iroasHi)}).</p>
    </div>
    <div class="stats">
      ${stat("Sales lost in the cell", money(r.lostSales), `90% range ${money(r.lostLo)} to ${money(r.lostHi)}`)}
      ${stat("Spend held back", money(r.spendHeld), `${ov.testDays} days, ${r.markets.length} markets`)}
      ${stat("Return per $1", roi(r.iroas), `platform claims ${roi(ov.platformRoas[c])}`)}
      ${stat("Clears breakeven", prob(r.probAbove), `breakeven ${roi(r.breakeven)}`)}
    </div>
    ${isSC ? `<div class="card"><div class="card-head"><h3>Actual sales vs. the synthetic control</h3><span class="muted">daily, ${CH[c].name} cell</span></div>
      <p class="muted">Before launch the blend tracks the cell within ±${pct(r.preFitMape)} a day. After launch, the gap between the lines is the sales ${CH[c].name} was driving.</p>
      <div id="sc-chart"></div></div>
    <div class="card"><div class="card-head"><h3>Sales lost, adding up over the test</h3><span class="muted">running total from launch, ${CH[c].name} cell</span></div>
      <p class="muted">Each day's gap between the synthetic control and actual sales, added up since launch. A line that climbs steadily means ${CH[c].name} was driving sales every day it was off. It ends at ${money(r.lostSales)}, and the bar at the end is the 90% range (${money(r.lostLo)} to ${money(r.lostHi)}).</p>
      <div id="cum-chart"></div></div>` : ""}
    <div class="grid2 wide-left">
      <div class="card"><div class="card-head"><h3>How sure are we?</h3><span class="muted">${r.placeboWindows} placebo windows</span></div>
        <p class="muted">Each bar is the answer we would get if the read were off by as much as it was on a past window when nothing changed. The spread is the honest range.</p>
        ${histogram({ values: r.iroasDraws, lo: r.iroasLo, hi: r.iroasHi, est: r.iroas, breakeven: r.breakeven, color: CH[c].color, fmt: roi })}
      </div>
      <div class="card">
        <h3>Who is in the blend</h3>
        <p class="muted">Control markets the synthetic control leans on, by weight.</p>
        ${barList(r.weights.slice(0, 8).map(w => ({ label: w.market, value: w.w, color: CH[c].color })), { fmt: v => pct(v, 0) })}
        <p class="fine">Weights are positive and sum to 100%, so the stand-in is a real mix of markets and can't extrapolate.</p>
      </div>
    </div>
    <div class="card second-read">
      <div class="card-head"><h3>Second read: Bayesian</h3>${b.call === r.methodCall ? `<span class="pill ok">Agrees · ${esc(b.call)}</span>` : `<span class="pill warn">Splits · Bayesian says ${esc(b.call.toLowerCase())}</span>`}</div>
      <p class="muted">${b.call === r.methodCall
        ? `The Bayesian model reaches the same call, so the ${esc(r.call.toLowerCase())} stands.`
        : `The Bayesian model reaches a different call, so ${CH[c].name} is held flat until a retest settles it. The second read can hold a call back, never push one forward.`}</p>
      <div class="grid2 wide-left flat">
        <div>${histogram({ values: b.iroasDraws, lo: b.iroasLo, hi: b.iroasHi, est: b.iroas, breakeven: b.breakeven, color: "#8A89A3", fmt: roi })}
          <p class="fine">4,000 draws from the model. ${roi(b.iroas)} per $1, 90% range ${roi(b.iroasLo)} to ${roi(b.iroasHi)}, ${prob(b.probAbove)} chance of clearing breakeven.</p></div>
        <dl class="kv">
          <div><dt>Model</dt><dd>weekly cell sales = a blend of the ${ov.controlCount} control markets + noise, fitted on 52 weeks</dd></div>
          <div><dt>Prior on weights</dt><dd>centred on an even blend</dd></div>
          <div><dt>Weekly noise (posterior)</dt><dd>±${pct(b.noiseSd)}</dd></div>
          <div><dt>Week-to-week correlation</dt><dd>${b.residualCorr.toFixed(2)} (ranges widened to match)</dd></div>
          <div><dt>Pre-launch fit error</dt><dd>±${pct(b.preFitMape)} a week</dd></div>
        </dl>
      </div>
    </div>
    <div class="card"><h3>Markets in this cell</h3><div class="cell-markets">${r.marketNames.map(n => `<span>${esc(n)}</span>`).join("")}</div></div>`;
  if (isSC) {
    const box = body.querySelector("#sc-chart");
    const startI = r.chart.findIndex(p => p.date === ov.testStart);
    box.appendChild(lineChart({
      dates: r.chart.map(p => p.date), shadeFrom: startI, shadeLabel: `${CH[c].name} dark`, yFmt: v => money(v),
      series: [
        { label: "Actual sales", values: r.chart.map(p => p.actual), color: "#20204A", width: 1.8 },
        { label: "Synthetic control (no test)", values: r.chart.map(p => p.counterfactual), color: CH[c].color, dash: "5 4", width: 1.8 }
      ]
    }));
    const post = r.chart.slice(startI);
    let run = 0;
    const cum = post.map(p => (run += p.counterfactual - p.actual));
    body.querySelector("#cum-chart").appendChild(lineChart({
      dates: post.map(p => p.date), yFmt: v => money(v), height: 240, zero: true,
      endRange: { lo: r.lostLo, hi: r.lostHi, color: CH[c].color, label: "90% range" },
      series: [{ label: "Sales lost so far", values: cum, color: CH[c].color, width: 2.4 }]
    }));
  }
}

function decisionFields(ov) {
  return `<dl class="decision-fields">
    <div><dt>Decision type</dt><dd>${esc(ov.decision.type)}</dd></div>
    <div><dt>Channels in scope</dt><dd>Meta, Google non-brand search, TikTok</dd></div>
    <div><dt>KPI</dt><dd>${esc(ov.decision.kpi[0].toUpperCase() + ov.decision.kpi.slice(1))}</dd></div>
    <div><dt>Decision due</dt><dd>${longDate(ov.decision.due)} · ${esc(ov.decision.dueFor)}</dd></div>
  </dl>`;
}
// ---------- 04 readout ----------
// The shareable result for the CMO and CFO: a three-line summary, one scorecard row per channel
// (range drawn against breakeven, details on hover and on expand), trust checks, and limits.
const CALL_COLOR = { Scale: "#137A52", Hold: "#8A89A3", Cut: "#C2354F" };
function rangeBar(r, claim, dom) {
  const W = 300, H = 34, x = (v) => 8 + (v - dom[0]) / (dom[1] - dom[0]) * (W - 16);
  const c = CALL_COLOR[r.call];
  return `<svg viewBox="0 0 ${W} ${H}" class="range-bar" aria-hidden="true">
    <line x1="${x(dom[0])}" x2="${x(dom[1])}" y1="17" y2="17" class="rb-base"/>
    <line x1="${x(0)}" x2="${x(0)}" y1="8" y2="26" class="rb-zero"/>
    <line x1="${x(r.breakeven)}" x2="${x(r.breakeven)}" y1="3" y2="31" class="rb-be"/>
    <line x1="${x(r.iroasLo)}" x2="${x(r.iroasHi)}" y1="17" y2="17" stroke="${c}" stroke-width="8" stroke-linecap="round" opacity=".35"/>
    <circle cx="${x(r.iroas)}" cy="17" r="5" fill="${c}"/>
    <path d="M${x(claim)},10 l6,7 l-6,7 l-6,-7z" class="rb-claim"/>
  </svg>`;
}
function decisionLine(x) {
  const ch = CH[x.r.channel].name;
  if (x.r.call === "Scale") return `<b>Scale ${ch} +${Math.round(x.change * 100)}%</b>: about ${signed(x.deltaSales)}/mo in sales (range ${signed(x.salesLo)} to ${signed(x.salesHi)}).`;
  if (x.r.call === "Cut") return `<b>Cut ${ch} ${Math.round(x.change * 100)}%</b>: saves ${money(-x.delta)}/mo of spend for about ${signed(x.deltaSales)}/mo in sales.`;
  return `<b>Hold ${ch} flat</b>: ${x.r.agree === false ? "the two reads split" : "too close to breakeven to call"}. Retest with a larger cell.`;
}
export async function explainView(ctx) {
  const { el, wsId } = ctx;
  el.innerHTML = stepper(ctx) + pageHead("Step 04", "Readout", "The shareable result of this test, for the CMO and the CFO.") + `<div id="ex-body"></div>` + stepFooter(ctx);
  const ov = await getOverview(wsId);
  const reads = await loadReads(ctx, el.querySelector("#ex-body"));
  if (!ctx.alive()) return;
  const plan = budgetPlan(ov, reads, wsId);
  const claimed = reads.reduce((s, r) => s + ov.monthlySpend[r.channel] * ov.platformRoas[r.channel], 0);
  const found = reads.reduce((s, r) => s + ov.monthlySpend[r.channel] * Math.max(r.iroas, 0), 0);
  const lo = Math.min(0, ...reads.map(r => r.iroasLo)), hi = Math.max(...reads.map(r => Math.max(r.iroasHi, ov.platformRoas[r.channel])));
  const dom = [lo - 0.2, hi + 0.3];
  el.querySelector("#ex-body").innerHTML = `
    <div class="readout-actions"><button class="btn primary" id="print-readout">Download readout (PDF)</button><span class="fine">Opens your browser's print dialog. Choose "Save as PDF."</span></div>
    <div class="card readout-summary">
      <div class="rs-row"><div class="rs-k">Test informs</div><div class="rs-v">${esc(ov.decision.type)} across Meta, Google non-brand search and TikTok for the ${esc(ov.decision.dueFor)}, judged on ${esc(ov.decision.kpi)}. Decision due ${longDate(ov.decision.due)}.</div></div>
      <div class="rs-row"><div class="rs-k">Finding</div><div class="rs-v">Across the three channels, the platforms claim about <b>${(claimed / found).toFixed(1)} times</b> the sales the test measured. ${(() => { const sc = reads.filter(r => r.call === "Scale").map(r => CH[r.channel].name); return sc.length ? `${join3(sc)} clearly ${sc.length === 1 ? "pays" : "pay"} back.` : ""; })()}</div></div>
      <div class="rs-row"><div class="rs-k">Decision</div><div class="rs-v"><ul class="decisions">${plan.rows.map(x => `<li>${decisionLine(x)}</li>`).join("")}</ul>
        <div class="fine">Total budget ${Math.abs(plan.total.delta) < 1 ? "flat" : signed(plan.total.delta) + "/mo"} · expected contribution ${signed(plan.total.contribution)}/mo · <a href="#/w/${wsId}/call">budget detail →</a></div></div></div>
    </div>
    <div class="card scorecard">
      <div class="sc-head"><span>Channel</span><span>Call</span><span>Measured return per $1</span><span>90% range vs. breakeven</span><span>Clears breakeven</span><span>Second read</span></div>
      ${reads.map(r => {
        const claim = ov.platformRoas[r.channel];
        const tip = `Sales lost while dark: ${money(r.lostSales)} (${pct(r.liftPct)} of cell sales) · spend held back: ${money(r.spendHeld)} · ${r.markets.length} markets, ${ov.testDays} days`;
        return `<details class="sc-row" style="--ch:${CH[r.channel].color}">
          <summary title="${esc(tip)}">
            <span class="sc-ch">${chDot(r.channel)}<b>${CH[r.channel].name}</b><span class="muted">${CH[r.channel].note}</span></span>
            <span>${badge(r.call)}</span>
            <span class="sc-num">${roi(r.iroas)}<span class="muted">claim ${roi(claim)}</span></span>
            <span>${rangeBar(r, claim, dom)}<span class="sc-rng">${roi(r.iroasLo)} to ${roi(r.iroasHi)}</span></span>
            <span class="sc-p">${prob(r.probAbove)}</span>
            <span>${r.agree === false ? `<span class="pill warn">Splits</span>` : `<span class="pill ok">Agrees</span>`}</span>
          </summary>
          <div class="sc-detail">
            <p>${CH[r.channel].name} went dark in ${r.markets.length} markets for ${ov.testDays} days. ${r.lostSales > 0 ? `Sales there came in ${pct(r.liftPct)} below what the matched markets predicted, about ${money(r.lostSales)} against ${money(r.spendHeld)} of spend held back.` : `Sales there held up, with no sign ${CH[r.channel].name} was adding sales.`}</p>
            <p><b>So:</b> ${esc(r.why)}</p>
            <a href="#/w/${wsId}/read/${r.channel}" class="more">Full read →</a>
          </div>
        </details>`;
      }).join("")}
      <div class="legend sc-legend"><span><i class="dot-est"></i>Measured return</span><span><i class="bar-rng"></i>90% range</span><span><i class="dash"></i>Breakeven ${roi(reads[0].breakeven)}</span><span><i class="dia"></i>Platform's own claim</span><span class="muted">Click a row for the plain-words detail. Hover for sales lost and spend held back.</span></div>
    </div>
    <div class="trust-strip">
      <span class="chip ok" title="Every cell's synthetic match tracked it before launch within the ±5% limit.">✓ Fit check passed · worst cell ±${pct(ov.worstFit)}</span>
      <span class="chip" title="Scale at 80% or more from both reads, Cut at 20% or less, Hold otherwise. Locked before launch.">Rule: Balanced · locked at plan</span>
      <span class="chip" title="Confirmed with the client's finance team. Breakeven = 1 ÷ margin.">Margin ${Math.round(marginFor(wsId) * 100)}% · confirmed at plan</span>
      <span class="chip" title="On 40 simulated worlds where the true return is known, the 90% ranges contained it 87% of the time.">Ranges checked · 87% coverage in simulation</span>
      <span class="chip" title="Synthetic control is the primary read. A Bayesian second read can hold a call back, never push one forward.">Primary read: synthetic control</span>
    </div>
    <details class="card limits"><summary><h3>What this test can't tell you</h3></summary>
      <ul>
        <li>It measures the <b>average</b> return at current spend. The next dollar usually returns less.</li>
        <li>It covers ${ov.testDays} days, ${shortDate(ov.testStart)} to ${shortDate(ov.testEnd)}. Effects that build over months, and holiday weeks, are outside it.</li>
        <li>Google covers non-brand search only. Brand search stayed on everywhere.</li>
        <li>The four largest markets weren't tested. The result describes the other markets, and the media mix model carries it nationally.</li>
        <li>A 90% range should contain the true return about 9 times in 10. In simulation it did 87% of the time.</li>
      </ul>
    </details>`;
  el.querySelector("#print-readout").addEventListener("click", () => {
    const ds = [...el.querySelectorAll("details")];
    const was = ds.map(d => d.open);
    ds.forEach(d => { d.open = true; });
    document.body.classList.add("print-readout");
    window.print();
    document.body.classList.remove("print-readout");
    ds.forEach((d, i) => { d.open = was[i]; });
  });
}
const join3 = (a) => a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + " and " + a.at(-1);

// ---------- 05 make the call ----------
export async function callView(ctx) {
  const { el, wsId } = ctx;
  el.innerHTML = stepper(ctx) + pageHead("Step 05", "Make the call", "Cut, hold or scale each channel, and what that does to next quarter's budget.") + `<div id="call-body"></div>` + stepFooter(ctx);
  const ov = await getOverview(wsId);
  const reads = await loadReads(ctx, el.querySelector("#call-body"));
  if (!ctx.alive()) return;
  const draw = () => {
    const plan = budgetPlan(ov, reads, wsId);
    el.querySelector("#call-body").innerHTML = `
      <div class="grid3">${reads.map(r => `<div class="card decision call-${r.call.toLowerCase()}-card">
        <div class="cell-head">${chDot(r.channel)}<b>${CH[r.channel].name}</b>${badge(r.call)}</div>
        <div class="dec-num">${roi(r.iroas)} <span>per $1 · ${prob(r.probAbove)} chance above ${roi(r.breakeven)}</span></div>
        ${splitNote(r)}
        <p>${esc(r.why)}</p></div>`).join("")}</div>
      <div class="grid2 wide-left">
        <div class="card">
          <div class="card-head"><h3>Next quarter's budget</h3><button class="link" id="reset-budget">Reset to recommendation</button></div>
          <p class="muted">Each call moves its own channel: Scale up to +25% this quarter, Cut by half, Hold flat. The total budget follows from the calls, so it can rise or fall. Edit any change to try another plan; the calls themselves don't change.</p>
          <details class="rule"><summary>How each call is made · Balanced rule, locked at the plan step</summary>
            ${ruleList}
            <p>Budget moves only on strong, consistent evidence. A split or a wide range is a reason to keep spend where it is and test longer.</p>
          </details>
          <table class="tbl budget">
            <thead><tr><th>Channel</th><th>Call</th><th>Monthly now</th><th>Change</th><th>Monthly next</th><th>Sales effect, 90% range</th></tr></thead>
            <tbody>${plan.rows.map(x => `<tr class="${x.flag ? "flagged" : ""}"><td>${chDot(x.r.channel)}${CH[x.r.channel].name}</td><td>${badge(x.r.call)}</td><td>${money(x.now)}</td>
              <td><span class="pct-in"><input type="number" step="5" data-ch="${x.r.channel}" value="${Math.round(x.change * 100)}">%</span>${x.edited ? `<div class="rec">recommended ${x.rec > 0 ? "+" : ""}${Math.round(x.rec * 100)}%</div>` : ""}</td>
              <td>${money(x.next)}</td><td class="${x.deltaSales >= 0 ? "pos" : "neg"}">${Math.abs(x.delta) < 1 ? "+$0" : `${signed(x.deltaSales)}<div class="rng-cell">${signed(x.salesLo)} to ${signed(x.salesHi)}</div>`}</td></tr>
              ${x.flag ? `<tr class="flag-row"><td colspan="6">⚠ ${esc(x.flag)}</td></tr>` : ""}`).join("")}</tbody>
            <tfoot><tr><td colspan="2">Total</td><td>${money(plan.total.now)}</td><td>${Math.abs(plan.total.delta) < 1 ? "flat" : (plan.total.delta > 0 ? "+" : "") + pct(plan.total.delta / plan.total.now, 0)}</td><td>${money(plan.total.next)}</td><td class="${plan.total.deltaSales >= 0 ? "pos" : "neg"}">${plan.total.deltaSales >= 0 ? "+" : ""}${money(plan.total.deltaSales)}</td></tr></tfoot>
          </table>
          <div class="impact"><div><span>Expected contribution change</span><b class="${plan.total.contribution >= 0 ? "pos" : "neg"}">${plan.total.contribution >= 0 ? "+" : ""}${money(plan.total.contribution)}/mo</b></div>
            <div><span>Over the quarter, phased in</span><b class="${plan.total.quarter >= 0 ? "pos" : "neg"}">${signed(plan.total.quarter)}</b></div></div>
          <p class="fine">Sales effect = change in spend × the tested return per $1. That assumes the next dollar works like the average one, which overstates gains on big increases. Scale in steps of 15 to 25% and let the media mix model's response curves set the ceiling. The quarter figure phases the change in: a third in month one, two thirds in month two, all of it in month three.</p>
        </div>
        <div class="card">${marginControl(ctx)}</div>
      </div>
      <div class="card">
        <h3>What happens next</h3>
        <ol class="next">
          ${reads.filter(r => r.call === "Scale").map(r => `<li><b>${CH[r.channel].name}:</b> raise spend in steps over the quarter and keep 3 to 4 markets dark as a running holdout to confirm the return holds at higher spend.</li>`).join("")}
          ${reads.filter(r => r.call === "Hold").map(r => `<li><b>${CH[r.channel].name}:</b> keep spend flat${r.agree === false ? " until the two reads reach the same call" : ""}. Retest with a larger cell, sized at the Plan step so the range is narrow enough to call. More markets narrow the range faster than more weeks. If no practical cell gets there, the media mix model carries the channel until the next test.</li>`).join("")}
          ${reads.filter(r => r.call === "Cut").map(r => `<li><b>${CH[r.channel].name}:</b> cut in stages and watch sales in the markets with the deepest cuts. A new creative approach can earn a retest.</li>`).join("")}
          <li><b>All channels:</b> send these results to the media mix model as priors, so the always-on model starts from what the tests measured.</li>
        </ol>
        <div class="actions">
          <a class="btn primary" href="#/w/${wsId}/explain">Open the readout (PDF) →</a>
          <button class="btn ghost" id="meridian">Export priors for Meridian</button>
          <a class="btn ghost" href="#/w/${wsId}/compare">Compare methods →</a>
        </div>
      </div>`;
    el.querySelectorAll(".pct-in input").forEach(inp => inp.addEventListener("change", () => {
      budgetOverrides[wsId] = { ...(budgetOverrides[wsId] || {}), [inp.dataset.ch]: Math.max(-100, Math.min(200, +inp.value || 0)) / 100 };
      draw();
    }));
    el.querySelector("#reset-budget").addEventListener("click", () => { delete budgetOverrides[wsId]; draw(); });
    el.querySelector("#meridian").addEventListener("click", () => exportMeridian(ov, reads));
    wireMargin(ctx);
  };
  draw();
}

function meridianPayload(ov, reads) {
  return {
    client: ov.name, test: { start: ov.testStart, end: ov.testEnd, design: "geo holdout, one channel dark per cell" },
    method: reads[0].method, note: "LogNormal ROI priors from the geo lift test, for Meridian's roi_m prior. Synthetic data.",
    channels: reads.map(r => ({ channel: CH[r.channel].name, roi_mean: +r.prior.meanRoi.toFixed(3), roi_sd: +r.prior.sdRoi.toFixed(3), lognormal_mu: +r.prior.mu.toFixed(4), lognormal_sigma: +r.prior.sigma.toFixed(4) }))
  };
}
function exportMeridian(ov, reads) {
  download(`${ov.id}_meridian_roi_priors.json`, JSON.stringify(meridianPayload(ov, reads), null, 2));
}

// ---------- compare methods ----------
export async function compareView(ctx) {
  const { el, wsId } = ctx;
  el.innerHTML = pageHead("Geo lift · Method check", "Compare methods", "The same test read two ways. When two sound methods agree, the call is solid. When they disagree, that is a reason to hold and retest, never to pick the friendlier number.") + `<div id="cmp-body"></div>`;
  const ov = await getOverview(wsId);
  const slot = el.querySelector("#cmp-body");
  const sc = await loadReads(ctx, slot, "sc", { consensus: false });
  if (!ctx.alive()) return;
  const by = await loadReads(ctx, slot, "bayes", { consensus: false });
  if (!ctx.alive()) return;
  const draw = () => {
    const rows = [];
    CHANNEL_IDS.forEach((c, i) => {
      for (const [r, m] of [[sc[i], "Synthetic control"], [by[i], "Bayesian"]]) rows.push({
        label: `${CH[c].name}`, sub: m, est: r.iroas, lo: r.iroasLo, hi: r.iroasHi, color: m === "Bayesian" ? shade(CH[c].color) : CH[c].color, truth: ov.truth[c]
      });
    });
    const disagree = CHANNEL_IDS.filter((c, i) => sc[i].call !== by[i].call);
    const priors = (rs) => rs.map(r => r.prior);
    slot.innerHTML = `
      <div class="card">
        <div class="card-head"><h3>Return per $1, both methods</h3>
          <label class="toggle"><input type="checkbox" id="truth" ${S.showTruth ? "checked" : ""}> Show the true value <span class="muted">(only knowable because the data is synthetic)</span></label></div>
        <div class="legend"><span><i style="background:#20204A"></i>Estimate with 90% range</span><span><i class="dash"></i>Breakeven</span>${S.showTruth ? `<span><i class="truth-key"></i>True value</span>` : ""}</div>
        ${rangePlot(rows, { refs: [{ x: sc[0].breakeven, label: `breakeven ${roi(sc[0].breakeven)}` }], showTruth: S.showTruth, rowH: 38 })}
      </div>
      <div class="card">
        <table class="tbl">
          <thead><tr><th>Channel</th><th>Method</th><th>Return per $1</th><th>90% range</th><th>Range width</th><th>Chance above breakeven</th><th>Call</th></tr></thead>
          <tbody>${CHANNEL_IDS.map((c, i) => [sc[i], by[i]].map((r, k) => `<tr class="${k ? "sub-row" : ""}">
            <td>${k ? "" : chDot(c) + CH[c].name}</td><td>${k ? "Bayesian" : "Synthetic control"}</td><td>${roi(r.iroas)}</td><td>${roi(r.iroasLo)} to ${roi(r.iroasHi)}</td>
            <td>${(r.iroasHi - r.iroasLo).toFixed(2)}</td><td>${prob(r.probAbove)}</td><td>${badge(r.call)}</td></tr>`).join("")).join("")}</tbody>
        </table>
      </div>
      <div class="grid2">
        <div class="card accent"><h3>${disagree.length ? `Where they disagree: ${disagree.map(c => CH[c].name).join(", ")}` : "The two methods agree on every call"}</h3>
          ${disagree.length ? disagree.map(c => {
            const i = CHANNEL_IDS.indexOf(c);
            const s = sc[i], b = by[i];
            return `<p>Synthetic control puts ${CH[c].name} at ${roi(s.iroas)} per $1 (${roi(s.iroasLo)} to ${roi(s.iroasHi)}), a ${prob(s.probAbove)} chance of clearing breakeven at ${roi(s.breakeven)}, and says <b>${s.call.toLowerCase()}</b>. The Bayesian read puts it at ${roi(b.iroas)} (${roi(b.iroasLo)} to ${roi(b.iroasHi)}), a ${prob(b.probAbove)} chance, and says <b>${b.call.toLowerCase()}</b>.</p>
              <p><b>Our call:</b> hold ${CH[c].name} flat and retest with a larger ${CH[c].name} cell, sized at the Plan step so the range is narrow enough to call. When sound methods split, the evidence isn't strong enough to move money yet, and a retest is cheap compared with a wrong cut.</p>`;
          }).join("") : `<p>Each channel lands on the same side of breakeven under both methods. That makes the budget call robust to the choice of model.</p>`}
        </div>
        <div class="card how"><h3>How the two differ</h3>
          <ul>
            <li><b>Synthetic control</b> (the method family behind Meta's GeoLift) fits a blend of control markets on daily sales. Its range comes from rerunning the read on past weeks when nothing changed, so its chance of paying back is an approximation from that spread. Few assumptions, easy to explain.</li>
            <li><b>Bayesian regression</b> fits the blend on weekly sales with a prior and returns a full probability distribution, so its chance of paying back is a true probability. Results plug straight into a Bayesian media mix model like Google's Meridian.</li>
          </ul></div>
      </div>
      <div class="card">
        <h3>Do the ranges hold up? Checked on 40 simulated worlds</h3>
        <p class="muted">Every world has a different random history and a known true return per channel. A 90% range should contain the truth about 90% of the time.</p>
        <table class="tbl">
          <thead><tr><th>Method</th><th>Channel</th><th>Average bias</th><th>Typical error</th><th>Range contained the truth</th></tr></thead>
          <tbody>${VALIDATION.map(v => `<tr><td>${v[0]}</td><td>${v[1]}</td><td>${v[2]}</td><td>${v[3]}</td><td>${v[4]}</td></tr>`).join("")}</tbody>
        </table>
        <p class="fine">Results from <code>test/coverage.js</code>, which builds 40 worlds shaped like Lumen &amp; Oak (new random history each time), runs the full design and both reads, and scores them against the known truth. Rerun it with <code>node test/coverage.js 40</code>.</p>
        <p class="fine">240 reads in all. Overall the ranges contained the truth 87% of the time. Average bias is small next to the typical error: the largest is +$0.08 per $1.</p>
      </div>
      <div class="card">
        <div class="card-head"><h3>Feed the media mix model</h3><button class="btn ghost" id="meridian">Download priors (JSON)</button></div>
        <p class="muted">Each test result becomes a LogNormal prior on that channel's ROI in Meridian, Google's open-source media mix model. The always-on model then starts from what the experiment measured.</p>
        <table class="tbl">
          <thead><tr><th>Channel</th><th>ROI mean</th><th>ROI sd</th><th>LogNormal μ</th><th>LogNormal σ</th></tr></thead>
          <tbody>${priors(S.method === "bayes" ? by : sc).map(p => `<tr><td>${chDot(p.channel)}${CH[p.channel].name}</td><td>${p.meanRoi.toFixed(2)}</td><td>${p.sdRoi.toFixed(2)}</td><td>${p.mu.toFixed(3)}</td><td>${p.sigma.toFixed(3)}</td></tr>`).join("")}</tbody>
        </table>
        <pre class="code">${esc(meridianSnippet(priors(S.method === "bayes" ? by : sc)))}</pre>
        <p class="fine">Priors come from the primary read, synthetic control. A channel the two reads split on exports with its full spread, so the media mix model leans on it less.</p>
      </div>`;
    slot.querySelector("#truth").addEventListener("change", (e) => { S.showTruth = e.target.checked; draw(); });
    slot.querySelector("#meridian").addEventListener("click", () => exportMeridian(ov, S.method === "bayes" ? by : sc));
  };
  draw();
}
const VALIDATION = [
  ["Synthetic control", "Meta", "−0.01", "0.17", "80%"], ["Synthetic control", "Google", "+0.08", "0.30", "93%"], ["Synthetic control", "TikTok", "+0.05", "0.39", "88%"],
  ["Bayesian", "Meta", "−0.02", "0.15", "88%"], ["Bayesian", "Google", "+0.05", "0.25", "93%"], ["Bayesian", "TikTok", "+0.06", "0.40", "78%"]
];
function shade(hex) { // lighter tint of a channel colour for the second method
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const mix = (v) => Math.round(v + (255 - v) * 0.45);
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}
function meridianSnippet(ps) {
  return `import tensorflow_probability as tfp
from meridian import constants
from meridian.model import prior_distribution

# Channel order: ${ps.map(p => CH[p.channel].name).join(", ")}
roi_prior = tfp.distributions.LogNormal(
    [${ps.map(p => p.mu.toFixed(3)).join(", ")}],   # mu
    [${ps.map(p => p.sigma.toFixed(3)).join(", ")}],   # sigma
    name=constants.ROI_M,
)
prior = prior_distribution.PriorDistribution(roi_m=roi_prior)`;
}

// ---------- coming soon ----------
const SOON = {
  mmm: { title: "MMM calibration", tag: "Next tool", body: "Runs Google's Meridian on the client's weekly spend and sales, using every geo lift result as a prior on that channel's ROI. The output is a response curve per channel, which tells the budget planner how far to scale before returns fall off.", inputs: ["Weekly spend by channel and market", "Sales of record (Shopify)", "Geo lift priors from this tool"] },
  creative: { title: "Creative testing", tag: "Next tool", body: "Uses the same market-matching engine to test two creative approaches against each other in matched cells, so creative decisions meet the same standard of evidence as channel decisions.", inputs: ["Matched cells from step 01", "Creative IDs from each ad platform", "Sales of record"] },
  planner: { title: "Budget planner", tag: "Next tool", body: "Turns the calls and the response curves into a quarterly plan by channel and month, with the expected range of sales and contribution, ready for the CFO.", inputs: ["Calls from step 05", "Response curves from MMM calibration", "Margin and budget limits"] }
};
export function soonView(ctx) {
  const t = SOON[ctx.arg] || SOON.mmm;
  ctx.el.innerHTML = pageHead(t.tag, t.title) + `
    <div class="card soon-card">
      <p>${esc(t.body)}</p>
      <h4>Plugs into</h4><ul>${t.inputs.map(i => `<li>${esc(i)}</li>`).join("")}</ul>
      <p class="fine">Every tool shares the same workspace, data connections and results store, so adding one means adding a screen and a calculation module. Nothing else changes.</p>
    </div>`;
}
