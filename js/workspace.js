// Builds a ready-to-use client workspace: history -> matched design -> the test as it ran.
import { generateHistory, applyDarkTest, WORKSPACES } from "./data.js";
import { matchMarkets, designFromCells } from "./engine.js";

const cache = {};
export function buildWorkspace(id, { rematch = false } = {}) {
  if (cache[id] && !rematch) return cache[id];
  const cfg = WORKSPACES.find(w => w.id === id);
  const hist = generateHistory(cfg);
  const preTest = applyDarkTest(hist, {});                  // business as usual, used for matching
  const design = (cfg.cells && !rematch)
    ? designFromCells(preTest, cfg.cells)                   // saved result of matchMarkets()
    : matchMarkets(preTest, { perCell: cfg.marketsPerCell });
  const ws = applyDarkTest(hist, design.cells);             // the test as it actually ran
  return (cache[id] = { ws, design, preTest });
}
