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
  { id: "explain", num: "04", label: "Explain it" },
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
  if (route.name === "ws" && !WORKSPACES.find(w => w.id === route.wsId)) return go("#/workspaces");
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
        <label>Work email<input type="email" name="email" placeholder="you@brand.com"></label>
        <label>Password<input type="password" name="pw" placeholder="Any value works in the demo"></label>
        <button class="btn primary wide" type="submit">Sign in</button>
      </form>
      <div class="or"><span>or</span></div>
      <button class="btn ghost wide" id="demo-login">Continue as demo user</button>
      <p class="fine">Sign-in is mocked. Nothing you type is stored or sent anywhere.</p>
    </div>
  </div>`;
  const enter = () => {
    S.user = { name: "Demo analyst", org: "Jump 450 (concept)" };
    save();
    const next = sessionStorage.getItem("liftlab-next");
    sessionStorage.removeItem("liftlab-next");
    go(next && !next.includes("login") ? next : "#/workspaces");
  };
  app.querySelector("#login-form").addEventListener("submit", (e) => { e.preventDefault(); enter(); });
  app.querySelector("#demo-login").addEventListener("click", enter);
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
      ${navLink("channels", `<span class="tool-icon">⇆</span>Our channels`)}
      <div class="nav-foot">Synthetic data. Every number in this demo is made up, and the true answer is known so the method can be checked.</div>
    </nav>` : "";
  // The client switcher shows only inside a workspace, and only to users who can see more than one client.
  const visible = visibleWorkspaces();
  const switcher = wsId && visible.length > 1 ? `
    <label class="switcher"><span class="sr">Client workspace</span>
      <select id="ws-select">
        ${visible.map(w => `<option value="${w.id}"${w.id === wsId ? " selected" : ""}>${esc(w.name)}</option>`).join("")}
      </select></label>` : "";
  const methodToggle = wsId ? `
    <div class="seg" role="group" aria-label="Read method">
      ${Object.entries(METHODS).map(([k, v]) => `<button data-method="${k}" class="${S.method === k ? "on" : ""}" aria-pressed="${S.method === k}">${v}</button>`).join("")}
    </div>` : "";
  app.innerHTML = `
    <header class="topbar">
      <a class="wordmark" href="#/workspaces">Lift<span>Lab</span></a>
      ${switcher}
      <div class="topbar-right">
        ${methodToggle ? `<span class="seg-label">Read method</span>${methodToggle}` : ""}
        <div class="user"><span class="avatar">DA</span><span class="user-name">${esc(S.user.name)}</span>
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
  app.querySelectorAll("[data-method]").forEach(b => b.addEventListener("click", () => {
    S.method = b.dataset.method; save(); render();
  }));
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
