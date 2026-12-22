// Thin client for the worker. Every call is cached, so asking twice costs nothing.
import { decide } from "./engine.js";
import { CHANNELS } from "./data.js";

const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const pending = new Map();
const cache = new Map();
let seq = 0;

worker.onmessage = (e) => {
  const { id, ok, result, error } = e.data;
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  ok ? p.resolve(result) : p.reject(new Error(error));
};

function call(op, wsId, args = {}) {
  const key = JSON.stringify([op, wsId, args]);
  if (!cache.has(key)) {
    cache.set(key, new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, op, wsId, args });
    }));
  }
  return cache.get(key);
}
export const isReady = (op, wsId, args = {}) => cache.has(JSON.stringify([op, wsId, args]));

export const getOverview = (wsId) => call("overview", wsId);
export const getPower = (wsId) => call("power", wsId);
export const getRead = (wsId, channel, method) => call("read", wsId, { channel, method });
export const getReads = (wsId, method) =>
  Promise.all(CHANNELS.map(c => getRead(wsId, c.id, method)));

// Queue everything for a workspace in the order the screens need it.
// The method on screen goes first; the Bayesian reads are fast, so they come early either way.
export function prefetch(wsId, method = "sc") {
  getOverview(wsId);
  const order = method === "bayes" ? ["bayes", "sc"] : ["sc", "bayes"];
  for (const m of order) for (const c of CHANNELS) getRead(wsId, c.id, m);
  getPower(wsId);
}

// Re-score a read against a different margin (breakeven = 1 / margin) without rerunning it.
export function withMargin(r, margin) {
  const be = 1 / margin;
  const probAbove = r.iroasDraws.filter(x => x > be).length / r.iroasDraws.length;
  return { ...r, breakeven: be, probAbove, ...decide(probAbove, r.iroasLo, r.iroasHi, be) };
}

// Money moves only when the evidence agrees. If the two reads land on different calls,
// the final call is Hold: keep spend where it is and test longer.
const NAMES = { sc: "synthetic control", bayes: "the Bayesian read" };
export function withConsensus(r, other, method) {
  const own = { methodCall: r.call, otherCall: other.call, agree: r.call === other.call };
  if (own.agree) return { ...r, ...own };
  const [sc, by] = method === "sc" ? [r, other] : [other, r];
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  return {
    ...r, ...own, call: "Hold",
    why: `${cap(NAMES.sc)} says ${sc.call.toLowerCase()} and ${NAMES.bayes} says ${by.call.toLowerCase()}. Budget moves only when both reads agree, so spend stays flat. Retest with a larger cell, sized at the Plan step so the range is narrow enough to call.`
  };
}
