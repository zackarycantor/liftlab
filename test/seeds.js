// Find a seed for a workspace where each read lands within typical error of the truth.
import { WORKSPACES, CHANNELS, generateHistory, applyDarkTest } from "../js/data.js";
import { matchMarkets, readSyntheticControl, readBayesian } from "../js/engine.js";

const ws0 = WORKSPACES.find(w => w.id === (process.argv[2] || "lumen"));
const from = Number(process.argv[3] || 451), n = Number(process.argv[4] || 12);
for (let seed = from; seed < from + n; seed++) {
  const cfg = { ...ws0, seed };
  const hist = generateHistory(cfg);
  const design = matchMarkets(applyDarkTest(hist, {}), { perCell: cfg.marketsPerCell });
  const ws = applyDarkTest(hist, design.cells);
  const row = CHANNELS.map(c => {
    const s = readSyntheticControl(ws, design, c.id), b = readBayesian(ws, design, c.id);
    return `${c.id} ${s.iroas.toFixed(2)}/${b.iroas.toFixed(2)} ${s.call[0]}${b.call[0]}`;
  });
  console.log(seed, row.join(" | "));
}
