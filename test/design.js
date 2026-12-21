import { WORKSPACES, generateHistory, applyDarkTest } from "../js/data.js";
import { matchMarkets } from "../js/engine.js";
for (const cfg of WORKSPACES) {
  const d = matchMarkets(applyDarkTest(generateHistory(cfg), {}), { perCell: cfg.marketsPerCell });
  console.log(cfg.id, JSON.stringify(d.cells));
}
