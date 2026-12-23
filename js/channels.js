// "Our channels": how the tool would connect to each platform. All connections are mocked in the demo.
import { esc, pageHead, S } from "./ui.js";

const SOURCES = [
  {
    group: "Ad platforms", name: "Meta", sub: "Facebook + Instagram", color: "#3860BE",
    pull: "Daily spend and impressions by ad set and by DMA. Platform-reported conversions come in at the account level, since Meta doesn't return off-Meta conversions with the DMA breakdown.",
    how: "Marketing API, Insights endpoint, with the dma breakdown. Pulled nightly into the warehouse.",
    dark: "Meta's market targeting uses Comscore markets, not Nielsen DMAs, so each test DMA is mapped to its ZIP codes and those go in the ad set's excluded_geo_locations for the test dates. Then confirm spend in those DMAs reads zero.",
    docs: [["Insights API", "https://developers.facebook.com/docs/marketing-api/insights"], ["Breakdowns", "https://developers.facebook.com/docs/marketing-api/insights/breakdowns"], ["Targeting", "https://developers.facebook.com/docs/marketing-api/audiences/reference/basic-targeting"]]
  },
  {
    group: "Ad platforms", name: "Google Ads", sub: "Search, non-brand", color: "#1C8A80",
    pull: "Daily cost, clicks and conversions by campaign and location (segments.date with a metro segment).",
    how: "Google Ads API, GAQL queries on geographic_view and user_location_view.",
    dark: "Add the test DMAs (target type \"DMA Region\") as negative campaign criteria on non-brand campaigns. Brand campaigns stay on everywhere.",
    docs: [["GAQL overview", "https://developers.google.com/google-ads/api/docs/query/overview"], ["Location targeting", "https://developers.google.com/google-ads/api/docs/targeting/location-targeting"], ["Geo targets", "https://developers.google.com/google-ads/api/data/geotargets"]]
  },
  {
    group: "Ad platforms", name: "YouTube", sub: "Video campaigns in Google Ads", color: "#D14B5A",
    pull: "Daily cost, views and conversions by campaign and location.",
    how: "Same Google Ads API connection as search. The API reports on Video campaigns but can't change them.",
    dark: "Exclusions on Video campaigns go in through Google Ads scripts or by hand, with a checklist the tool generates. Demand Gen campaigns can be changed through the API directly. YouTube can be its own test cell.",
    docs: [["Google Ads API", "https://developers.google.com/google-ads/api/docs/start"], ["Video campaigns", "https://developers.google.com/google-ads/api/docs/video/overview"]]
  },
  {
    group: "Ad platforms", name: "TikTok", sub: "In-feed video", color: "#8E4FC0",
    pull: "Daily spend and platform-reported conversions by ad group, with a DMA breakdown from the audience report.",
    how: "TikTok API for Business reporting endpoints. Pulled nightly.",
    dark: "TikTok can't exclude locations, so each ad group targets a list of every DMA except the test cell's (up to 3,000 locations per ad group) for the test dates.",
    docs: [["API for Business", "https://business-api.tiktok.com/portal/docs"], ["Location targeting", "https://ads.tiktok.com/help/article/location-targeting"]]
  },
  {
    group: "Sales of record", name: "Shopify", sub: "Orders and revenue", color: "#4E7A27",
    pull: "Every order with its date, order total after refunds and shipping ZIP code. ZIP maps to DMA, which gives sales by market by day.",
    how: "Admin GraphQL API. A bulk operation loads the order history once. The orders/create and orders/updated webhooks keep it current, and a nightly check catches any missed deliveries.",
    dark: "Nothing to change. Shopify is the outcome the test measures, so it is the number a CFO already trusts.",
    docs: [["Orders query", "https://shopify.dev/docs/api/admin-graphql/latest/queries/orders"], ["Bulk operations", "https://shopify.dev/docs/api/usage/bulk-operations/queries"]]
  },
  {
    group: "Sales of record", name: "Google Analytics 4", sub: "Site behaviour", color: "#C27C0E",
    pull: "Daily sessions and conversions by city and region, as a second outcome and a data-quality check. GA4 has no DMA dimension, so cities roll up to DMA in the warehouse.",
    how: "GA4 Data API, runReport with the date, city and region dimensions.",
    dark: "Nothing to change. If GA4 and Shopify move apart in the test markets, the tool flags it before anyone reads the result.",
    docs: [["Data API", "https://developers.google.com/analytics/devguides/reporting/data/v1"], ["Dimensions", "https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema"]]
  }
];

// A client user sees the status of their own connected accounts, not Jump's integration notes.
function clientConnections(ctx) {
  const synced = ["6:02 AM", "6:04 AM", "6:04 AM", "6:07 AM", "5:58 AM", "6:10 AM"];
  ctx.el.innerHTML = pageHead("Data", "Data connections",
    "The accounts connected to this workspace. Data refreshes every night. In this demo every connection is mocked.") + `
    <div class="card"><table class="tbl">
      <thead><tr><th>Source</th><th>What it provides</th><th>Access</th><th>Status</th><th>Last sync</th></tr></thead>
      <tbody>${SOURCES.map((s, i) => `<tr><td><b>${esc(s.name)}</b><div class="muted">${esc(s.sub)}</div></td>
        <td>${s.group === "Sales of record" ? "Sales of record" : "Spend and delivery by market"}</td>
        <td>${s.group === "Sales of record" ? "Read only" : "Read only · location edits after plan approval"}</td>
        <td><span class="pill ok">Connected</span></td><td>Today, ${synced[i]}</td></tr>`).join("")}</tbody>
    </table>
    <p class="fine">Only order date, order total and ZIP code are stored from your store. No names, emails or street addresses. To add or remove an account, contact your Jump 450 team.</p></div>`;
}

export function channelsView(ctx) {
  if (S.user && S.user.client) return clientConnections(ctx);
  const groups = [...new Set(SOURCES.map(s => s.group))];
  ctx.el.innerHTML = pageHead("Data", "Our channels",
    "How the tool connects to each platform Jump buys on, plus the store and analytics that hold the sales of record. In this demo every connection is mocked and the data is synthetic.") + `
    <div class="card flow">
      <div class="flow-col"><div class="flow-h">Sources</div>${SOURCES.map(s => `<div class="flow-node" style="--c:${s.color}">${esc(s.name)}</div>`).join("")}</div>
      <div class="flow-arrow">→<span>nightly pull</span></div>
      <div class="flow-col"><div class="flow-h">Warehouse</div><div class="flow-node big">One table: <b>market × day</b><br><span>sales, spend by channel, test flags</span></div></div>
      <div class="flow-arrow">→</div>
      <div class="flow-col"><div class="flow-h">LiftLab</div><div class="flow-node big">Match · Plan · Read<br>Explain · Call</div></div>
      <div class="flow-arrow">→</div>
      <div class="flow-col"><div class="flow-h">Out</div><div class="flow-node">Client dashboard</div><div class="flow-node">Meridian priors</div><div class="flow-node">Location lists for the ad platforms</div></div>
    </div>
    <p class="muted">The unit everything joins on is the Nielsen DMA, the standard US media market. Where a platform reports at a finer level (city, ZIP), it rolls up to DMA. The demo uses 60 large metros.</p>
    ${groups.map(g => `<h2 class="section">${esc(g)}</h2>
    <div class="grid3 sources">${SOURCES.filter(s => s.group === g).map(s => `
      <div class="card source" style="--c:${s.color}">
        <div class="src-head"><div><div class="src-name">${esc(s.name)}</div><div class="muted">${esc(s.sub)}</div></div><span class="pill mock">Mocked</span></div>
        <dl class="src-dl">
          <dt>What comes in</dt><dd>${esc(s.pull)}</dd>
          <dt>How</dt><dd>${esc(s.how)}</dd>
          <dt>Running the test</dt><dd>${esc(s.dark)}</dd>
        </dl>
        <div class="src-docs">${s.docs.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)} ↗</a>`).join("")}</div>
      </div>`).join("")}</div>`).join("")}
    <div class="card how">
      <h3>Guardrails</h3>
      <ul>
        <li>Read-only access to ad accounts by default. Location changes are written only after a person approves the test plan, and each platform's targeting is read back to confirm it took.</li>
        <li>A test can't launch until each cell's spend and sales have loaded cleanly for the full matching window.</li>
        <li>Platform-reported conversions are kept for the "platforms say" comparison and never used as the outcome.</li>
        <li>Only order date, order total and ZIP code are stored from Shopify. No names, emails or street addresses.</li>
      </ul>
    </div>`;
}
