// Run: node tests/interactive-trend.test.cjs. No network, no dependencies.
// The "All scopes" points of the Trends tab are made from the Interactive datasets, in the shape of a report's trend file.
const path = require("path");
const { trendSummaryOfDataset } = require(path.join(__dirname, "..", "src", "pipeline", "interactive-trend.js"));
let fail = 0; const eq = (n, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) fail++; console.log(ok ? "PASS" : "FAIL", n, ok ? "" : `\n  got ${JSON.stringify(g)}\n  want ${JSON.stringify(w)}`); };

const P = (o, p, s = "other") => ({ o, p, s, d: "2026-11-24 10:00:00", t: "x", u: "", l: 0, c: 0, h: 0, v: 0 });
const A = (o, k, extra = {}) => ({ o, k, x: "NDTV", s: "air-quality", d: "2026-11-24", t: "t", u: "u", ...extra });
const ds = {
  dateFrom: "2026-11-23", dateTo: "2026-11-29", generatedAt: "2026-12-01T00:00:00Z", orgs: ["A", "B", "C"],
  posts: [P("A", "li"), P("A", "li", "climate"), P("A", "ig"), P("B", "x"), P("B", "yt", "sustainability")],
  articles: [A("A", "tv"), A("B", "press"), A("B", "press", { z: 1 }), A("B", "tv", { z: 1 })],
};
const t = trendSummaryOfDataset(ds, "All-Scope-1-week-29Nov2026-Wk47-21orgs.json");
eq("the period, the organisations and the file come through", [t.dateFrom, t.dateTo, t.orgs, t.file], ["2026-11-23", "2026-11-29", ["A", "B", "C"], "All-Scope-1-week-29Nov2026-Wk47-21orgs.json"]);
eq("every post counts, whatever its scope, per platform", [t.scores.A.li, t.scores.A.ig, t.scores.B.x, t.scores.B.yt], [2, 1, 1, 1]);
eq("only real articles count (placeholders are left out), split into TV and print", [t.scores.A.tv, t.scores.A.print, t.scores.B.tv, t.scores.B.print, t.scores.B.articles], [1, 0, 0, 1, 1]);
eq("the AI-assistant figures are zero", [t.scores.A.mentions, t.scores.A.aeo, t.scores.A.llmShare], [0, 0, 0]);
eq("SoV is the average of the news share and the social share", [t.scores.A.pressShare, t.scores.A.socialShare, t.scores.A.sovScore], [50, 60, 55]);
eq("an organisation with nothing scores 0 and is still listed", t.scores.C, { sovScore: 0, pressShare: 0, llmShare: 0, socialShare: 0, articles: 0, aeo: 0, social: 0, tv: 0, print: 0, mentions: 0, li: 0, x: 0, ig: 0, yt: 0 });
eq("a week with no posts or articles gives zeros, not NaN", trendSummaryOfDataset({ dateFrom: "a", dateTo: "b", orgs: ["A"], posts: [], articles: [] }).scores.A.sovScore, 0);
console.log(fail ? `${fail} FAILED` : "all passed"); process.exit(fail ? 1 : 0);
