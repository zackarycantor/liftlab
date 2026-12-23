// App shell: mocked login, workspace switcher, tool sidebar and a hash router.
import { WORKSPACES } from "./data.js";
import { S, save, esc, METHODS } from "./ui.js";
import { prefetch } from "./api.js";
import * as V from "./views.js";
import { channelsView } from "./channels.js";

const app = document.getElementById("app");
let renderToken = 0;

const STEPS = [
  { id: "overview", num: "", label: "Results dashboard" },
  { id: "match", num: "01", label: "Match markets" },
  { id: "plan", num: "02", label: "Plan the test" },
  { id: "read", num: "03", label: "Read the lift" },
  { id: "explain", num: "04", label: "Readout" },
  { id: "call", num: "05", label: "Make the call" }
];
const SOON = [
  { id: "mmm", label: "MMM calibration", tag: "Next" },
  { id: "creative", label: "Creative testing", tag: "Next" },
  { id: "planner", label: "Budget planner", tag: "Next" }
];
const VIEWS = {
  overview: V.overviewView, match: V.matchView, plan: V.planView, read: V.readView,
  explain: V.explainView, call: V.callView, compare: V.compareView, channels: channelsView, soon: V.soonView
};

function parse() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "w" && parts[1]) return { name: "ws", wsId: parts[1], page: parts[2] || "overview", arg: parts[3] };
  return { name: parts[0] || "workspaces" };
}
const go = (hash) => { location.hash = hash; };

function render() {
  const route = parse();
  if (!S.user && route.name !== "login") {
    sessionStorage.setItem("liftlab-next", location.hash || "#/workspaces");
    return go("#/login");
  }
  if (route.name === "login") return renderLogin();
  const home = S.user.client ? `#/w/${S.user.client}/overview` : "#/workspaces";
  if (route.name === "workspaces" && S.user.client) return go(home);
  if (route.name === "ws" && !visibleWorkspaces().find(w => w.id === route.wsId)) return go(home);
  renderShell(route);
}

// Which client workspaces the signed-in user can open. A client user sees only their own.
export function visibleWorkspaces() {
  return S.user && S.user.client ? WORKSPACES.filter(w => w.id === S.user.client) : WORKSPACES;
}

// ---------- login (mocked) ----------
function renderLogin() {
  document.body.className = "is-login";
  app.innerHTML = `
  <div class="login">
    <div class="login-glow" aria-hidden="true"></div>
    <div class="login-card">
      <div class="wordmark big">Lift<span>Lab</span></div>
      <p class="login-sub">Geo lift testing for paid media. Find what really drives sales, then set the budget.</p>
      <form id="login-form" autocomplete="off">
        <label>Work email<input type="email" name="email" id="login-email" placeholder="you@company.com" required></label>
        <button class="btn primary wide" type="submit">Continue</button>
        <p class="login-err" id="login-err" hidden>No account for that email. Use one of the demo accounts below.</p>
      </form>
      <div class="demo-accounts">
        <div class="demo-head">Demo accounts</div>
        ${DEMO_ACCOUNTS.map(u => `<button type="button" class="demo-acct" data-email="${u.email}"><b>${u.email}</b><span>${u.label}</span></button>`).join("")}
      </div>
      <p class="fine">Sign-in is mocked: nothing you type is stored or sent anywhere. In production Jump staff sign in through Jump's single sign-on and client users are invited by email. The account decides what you see. Jump analysts see every client they're assigned to, and a client user sees only their own brand.</p>
    </div>
  </div>`;
  const enter = (user) => {
    S.user = user;
    save();
    const next = sessionStorage.getItem("liftlab-next");
    sessionStorage.removeItem("liftlab-next");
    go(next && !next.includes("login") ? next : (user.client ? `#/w/${user.client}/overview` : "#/workspaces"));
  };
  const field = app.querySelector("#login-email");
  app.querySelectorAll(".demo-acct").forEach(b => b.addEventListener("click", () => { field.value = b.dataset.email; app.querySelector("#login-err").hidden = true; field.focus(); }));
  app.querySelector("#login-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const user = accountFor(field.value);
    if (!user) { app.querySelector("#login-err").hidden = false; return; }
    enter(user);
  });
}

// Mocked accounts. The role and workspace access belong to the account, not to the sign-in screen.
const DEMO_ACCOUNTS = [
  { email: "analyst@jump450.example", label: "Measurement analyst, Jump 450 · sees every client", name: "Demo analyst", org: "Jump 450 (concept)", initials: "DA" },
  { email: "marketing@lumenandoak.example", label: "Marketing lead, Lumen & Oak · sees Lumen & Oak only", name: "Lumen & Oak marketing lead", org: "Lumen & Oak", initials: "LO", client: "lumen" },
];
// Any address at a known domain gets that domain's role, the way an SSO tenant or client invite would.
const DOMAINS = { "jump450.example": DEMO_ACCOUNTS[0], "lumenandoak.example": DEMO_ACCOUNTS[1],
  "tidewell.example": { name: "Tidewell marketing lead", org: "Tidewell Nutrition", initials: "TN", client: "tidewell" } };
function accountFor(email) {
  const e = String(email).trim().toLowerCase();
  const base = DOMAINS[e.split("@")[1]];
  if (!base) return null;
  const { label, ...u } = base;
  return { ...u, email: e };
}

// ---------- shell ----------
function renderShell(route) {
  document.body.className = "";
  const wsId = route.wsId;
  const ws = WORKSPACES.find(w => w.id === wsId);
  if (wsId) prefetch(wsId, S.method);
  const navLink = (page, html, extra = "") =>
    `<a href="#/w/${wsId}/${page}" class="nav-item${route.page === page ? " active" : ""}${extra}">${html}</a>`;
  const sidebar = wsId ? `
    <nav class="sidebar" aria-label="Tools">
      <div class="nav-group">Tools</div>
      <div class="nav-tool active-tool"><span class="tool-icon">◎</span>Geo lift</div>
      ${STEPS.map(s => navLink(s.id, `${s.num ? `<span class="step-num">${s.num}</span>` : `<span class="step-num">▦</span>`}${s.label}`, " sub")).join("")}
      ${navLink("compare", `<span class="tool-icon">⇄</span>Compare methods`)}
      ${SOON.map(t => `<a href="#/w/${wsId}/soon/${t.id}" class="nav-item soon${route.page === "soon" && route.arg === t.id ? " active" : ""}"><span class="tool-icon">＋</span>${t.label}<span class="soon-tag">${t.tag}</span></a>`).join("")}
      <div class="nav-group">Data</div>
      ${navLink("channels", `<span class="tool-icon">⇆</span>${S.user.client ? "Data connections" : "Our channels"}`)}
      <div class="nav-foot">Synthetic data. Every number in this demo is made up, and the true answer is known so the method can be checked.</div>
    </nav>` : "";
  // The client switcher shows only inside a workspace, and only to users who can see more than one client.
  const visible = visibleWorkspaces();
  const switcher = wsId && visible.length > 1 ? `
    <label class="switcher"><span class="sr">Client workspace</span>
      <select id="ws-select">
        ${visible.map(w => `<option value="${w.id}"${w.id === wsId ? " selected" : ""}>${esc(w.name)}</option>`).join("")}
      </select></label>` : "";
  app.innerHTML = `
    <header class="topbar">
      <a class="wordmark" href="${S.user.client ? `#/w/${S.user.client}/overview` : "#/workspaces"}">Lift<span>Lab</span></a>${S.user.client ? `<span class="role-chip">Client view</span>` : ""}
      ${switcher}
      <div class="topbar-right">
        <div class="user"><span class="avatar">${esc(S.user.initials || "DA")}</span><span class="user-name">${esc(S.user.name)}</span>
          <button class="link" id="signout">Sign out</button></div>
      </div>
    </header>
    <div class="shell${wsId ? "" : " no-side"}">
      ${sidebar}
      <main id="view" tabindex="-1"></main>
    </div>`;
  app.querySelector("#ws-select")?.addEventListener("change", (e) => {
    if (!e.target.value) return;
    const page = route.page && route.page !== "soon" ? route.page : "overview";
    go(`#/w/${e.target.value}/${page}${route.arg && page === "read" ? "/" + route.arg : ""}`);
  });
  app.querySelector("#signout").addEventListener("click", () => { S.user = null; save(); go("#/login"); });

  const el = app.querySelector("#view");
  const token = ++renderToken;
  const ctx = { el, wsId, ws, page: route.page, arg: route.arg, alive: () => token === renderToken, rerender: renderView };
  function renderView() {
    const t = ++renderToken;
    ctx.alive = () => t === renderToken;
    const fn = route.name === "ws" ? VIEWS[route.page] : V.workspacesView;
    if (!fn) return go(`#/w/${wsId}/overview`);
    Promise.resolve(fn(ctx)).catch(err => {
      console.error(err);
      el.innerHTML = `<div class="card error"><h3>Something went wrong</h3><pre>${esc(err.message)}</pre></div>`;
    });
  }
  renderView();
  window.scrollTo(0, 0);
}

window.addEventListener("hashchange", render);
render();
