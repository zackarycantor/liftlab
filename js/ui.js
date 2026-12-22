// Shared state, formatting and small UI helpers.
import { WORKSPACES } from "./data.js";

export const CH = {
  meta: { id: "meta", name: "Meta", note: "Facebook + Instagram", color: "#3860BE" },
  google: { id: "google", name: "Google", note: "Non-brand search", color: "#1C8A80" },
  tiktok: { id: "tiktok", name: "TikTok", note: "In-feed video", color: "#8E4FC0" }
};
export const CHANNEL_IDS = ["meta", "google", "tiktok"];
export const METHODS = { sc: "Synthetic control", bayes: "Bayesian" };

const saved = JSON.parse(sessionStorage.getItem("liftlab") || "{}");
export const S = {
  user: saved.user || null,
  // Method roles are fixed at the Plan step: synthetic control is the primary read, Bayesian the check.
  method: "sc",
  showTruth: false
};
export function save() {
  sessionStorage.setItem("liftlab", JSON.stringify({ user: S.user }));
}
// Contribution margin is confirmed with the client's finance team and locked at the Plan step.
export const marginFor = (wsId) => WORKSPACES.find(w => w.id === wsId).margin;

// ---------- formatting ----------
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function money(v, digits) {
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(digits ?? (a >= 1e7 ? 1 : 2))}M`;
  if (a >= 1e4) return `${sign}$${(a / 1e3).toFixed(digits ?? 0)}K`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(digits ?? 1)}K`;
  return `${sign}$${a.toFixed(0)}`;
}
export const roi = (v) => (v < 0 ? "−$" : "$") + Math.abs(v).toFixed(2);
export const pct = (v, d = 1) => (v < 0 ? "−" : "") + (Math.abs(v) * 100).toFixed(d) + "%";
export function prob(p) {
  if (p >= 0.995) return ">99%";
  if (p <= 0.005) return "<1%";
  return Math.round(p * 100) + "%";
}
export function longDate(iso) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
export function shortDate(iso) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

// ---------- pieces ----------
export const badge = (call) => `<span class="call call-${call.toLowerCase()}">${esc(call)}</span>`;
export const chDot = (c) => `<i class="dot" style="background:${CH[c].color}"></i>`;
export function loading(text) {
  return `<div class="loading"><span class="spinner"></span>${esc(text)}</div>`;
}
export function pageHead(eyebrow, title, lede = "", { meta = null } = {}) {
  const metaLine = meta ? `<div class="meta-line">${meta.map(m => `<span>${m}</span>`).join("")}</div>` : "";
  return `<header class="page-head"><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(title)}</h1>${lede ? `<p class="lede">${lede}</p>` : ""}${metaLine}</header>`;
}
export function stat(label, value, sub = "") {
  return `<div class="stat"><div class="stat-label">${esc(label)}</div><div class="stat-value">${value}</div>${sub ? `<div class="stat-sub">${sub}</div>` : ""}</div>`;
}
export function tabs(items, active, attr = "data-tab") {
  return `<div class="tabs" role="tablist">${items.map(i => `<button role="tab" class="tab${i.id === active ? " active" : ""}" ${attr}="${i.id}" aria-selected="${i.id === active}">${i.html}</button>`).join("")}</div>`;
}
export function download(filename, text, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
