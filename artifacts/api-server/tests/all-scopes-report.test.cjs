// Run: node tests/all-scopes-report.test.cjs  (needs the app's node_modules). No network, no Claude.
// The All scopes run also makes the long report: same generator and layout as a Full report (Client View: no Executive Summary,
// no Action Matrix), Press + Social only, every post counted whatever its subject, audited — and the Interactive dataset is published
// only after the report passed.
const Module = require("module"); const path = require("path"); const os = require("os"); const fs = require("fs");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "all-report-test-"));

// Claude CLI stub: the audit reviewer passes; every other generator step degrades (it must not be needed for this layout).
const claudeCalls = [];
const claudeStub = {
  askClaude: async (prompt) => { claudeCalls.push(String(prompt).slice(0, 80)); if (/independent auditor/i.test(prompt)) return '{"verdict":"pass","findings":[]}'; throw new Error("stubbed: no Claude in this test"); },
  usage: { calls: 0, failures: 0 }, ClaudeCliError: Error, resolveCli: () => ({}), childEnv: () => ({}),
};
const origLoad = Module._load;
Module._load = function (req, parent, ...a) { return /(^|[\\/])claude-cli(\.js)?$/.test(req) ? claudeStub : origLoad.call(this, req, parent, ...a); };

const P = (f) => path.join(__dirname, "..", "src", "pipeline", f);
const Pipe = require(P("pipeline.js"));
const AS = require(P("all-scopes.js"));
const H = require(P("all-scopes-html.js"));
const FW = require(P("frameworks"));
const N = require(P("report-naming.js"));

let fail = 0; const eq = (n, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) fail++; console.log(ok ? "PASS" : "FAIL", n, ok ? "" : `\n  got ${JSON.stringify(g)}\n  want ${JSON.stringify(w)}`); };

// ── the framework and the name ──
const all = FW.getFramework ? FW.getFramework("all") : null;
eq("the 'all' framework is registered but not offered as a subject in the Run form list", [FW.frameworkIds().includes("all"), FW.listFrameworks().some((f) => f.id === "all")], [true, false]);
eq("report name is All-Scope-<period>-<n>orgs.html", N.reportName({ subject: N.subjectOfFramework("all"), kind: "full", dateFrom: "2026-11-23", dateTo: "2026-11-29", orgs: 2 }), "All-Scope-1-week-29Nov2026-Wk47-2orgs.html");
eq("the file name says its subject is All", N.subjectOfName("All-Scope-1-week-29Nov2026-Wk47-2orgs.html"), "All");
let nameErr = ""; try { N.reportName({ subject: "All", kind: "benchmark", dateFrom: "2026-11-23", dateTo: "2026-11-29", org: "Alpha" }); } catch (e) { nameErr = e.message; }
eq("there is no benchmark or snapshot for All scopes", nameErr !== "", true);

// ── the run, with the real generator ──
const cfg = { ORGS: ["Alpha", "Beta"], DATE_FROM: "2026-11-23", DATE_TO: "2026-11-29", YOUTUBE_KEY: "", ORG_TW_HANDLES: { Alpha: "alpha_org", Beta: "beta_org" }, CLIENT_NAME: "Test", FRAMEWORK: "all", CLAUDE_KEY: "claude-cli", outDir };
const li = (url, text, date) => ({ url, text, date, likes: 3, comments: 1, shares: 0, author: "Alpha" });
const social = () => [
  { org: "Alpha", liData: { rawPosts: [li("https://www.linkedin.com/posts/alpha_hiring-activity-7000000000000000001-ab", "We are hiring an analyst", "2026-11-24 09:00:00")], followers: 1000, rawMeta: { followers: 1000, source: "timeline" } }, twData: { rawTweets: [{ url: "https://x.com/alpha_org/status/1", text: "Heat wave warning for the week", date: "2026-11-25 10:00:00", author: "alpha_org", likes: 2, replies: 0, retweets: 0, views: 50 }], followers: 500, rawMeta: { followers: 500, source: "timeline" } }, igData: { rawPosts: [], followers: 0, rawMeta: { followers: 0, source: "timeline" } } },
  { org: "Beta", liData: { rawPosts: [], followers: 200, rawMeta: { followers: 200, source: "timeline" } }, twData: { rawTweets: [{ url: "https://x.com/beta_org/status/2", text: "Annual report launch", date: "2026-11-26 10:00:00", author: "beta_org", likes: 1, replies: 0, retweets: 0, views: 20 }], followers: 100, rawMeta: { followers: 100, source: "timeline" } }, igData: { rawPosts: [], followers: 0, rawMeta: { followers: 0, source: "timeline" } } },
];
const arts = {
  Alpha: [
    { org: "Alpha", title: "Alpha on smog", url: "https://www.thehindu.com/a1", source: "The Hindu", date: "2026-11-24", text: "Alpha says smog" },
    { org: "Alpha", title: "Alpha climate study", url: "https://www.ndtv.com/a2", source: "NDTV", date: "2026-11-27", text: "study" },
  ],
  Beta: [{ org: "Beta", title: "Beta water report", url: "https://www.thehindu.com/b1", source: "The Hindu", date: "2026-11-25", text: "water" }],
};
const askClaude = async (prompt) => {
  const rows = [...prompt.matchAll(/^\[(\d+)\] (.*)$/gm)];
  return JSON.stringify(rows.map((m) => ({ i: Number(m[1]), s: /smog/i.test(m[2]) ? "AQ" : /climate|heat/i.test(m[2]) ? "CL" : /water/i.test(m[2]) ? "SU" : "OT" })));
};

(async () => {
  const published = []; const order = []; let htmlName = ""; let seenCfg = null; const reportLogs = [];
  const deps = {
    SocialER: { run: async () => social() }, YouTubeER: { run: async () => [] },
    fetchOrgArticles: async (_c, org) => arts[org], askClaude,
    costTracker: require(P("claude-client.js")).costTracker,
    publish: async (name, body, entry) => { order.push("publish"); published.push({ name, body, entry }); return true; },
    report: async (resumeCheckpoint) => {
      order.push("report");
      seenCfg = resumeCheckpoint.fingerprint;
      const r = await Pipe.run({ ...cfg, SCOPE_KEYWORDS: [], AEO_QUERIES: [], resumeCheckpoint }, (m, l) => reportLogs.push([l, m]));
      htmlName = r.htmlName;
      return r;
    },
  };
  const logs = [];
  const r = await AS.run(cfg, (m, l) => logs.push([l, m]), deps);

  eq("the report is made first, then the dataset is published", order, ["report", "publish"]);
  eq("the report is named as an All-Scope report and the dataset points at it", [htmlName, r.reportName, JSON.parse(published[0].body).report], ["All-Scope-1-week-29Nov2026-Wk47-2orgs.html", htmlName, htmlName]);
  eq("the saved-data fingerprint is the all framework, no scope keywords, no AI-search questions", [seenCfg.framework, seenCfg.scopeKeywords, seenCfg.aeoQueries], ["all", [], []]);
  const html = fs.readFileSync(path.join(outDir, htmlName), "utf8");
  const sections = [...html.matchAll(/<section\b[^>]*\bid="([a-z-]+)"/g)].map((m) => m[1]);
  eq("same sections as the Full report in Client View: no Executive Summary, no Action Matrix, no LLM Visibility", ["exec", "actions", "aeo"].filter((s) => sections.includes(s)), []);
  eq("it keeps the Press, TV, Momentum, Topic, Social and Scorecard sections", ["sov", "tv", "momentum", "topics", "social", "score"].filter((s) => !sections.includes(s)), []);
  eq("the badge says CLIENT VIEW and no SENTINEL note is left", [/>CLIENT VIEW</.test(html), /sentinel-note/.test(html.replace(/\.sentinel-note\s*\{[^}]*\}/g, ""))], [true, false]);
  eq("the sections are numbered 01.. without gaps", [...html.matchAll(/Section (\d\d)/g)].map((m) => m[1]).slice(0, sections.length), sections.map((_, i) => String(i + 1).padStart(2, "0")));
  eq("the page makes no claim about air quality in its own wording", [/Air Quality Media Intelligence/.test(html), /AQ-scoped/.test(html), /AQ Intelligence Platform/.test(html), /Triple Media Pulse/.test(html)], [false, false, false, false]);
  eq("the scorecard is Press + Social only (no LLM Visibility card)", [/LLM Visibility/i.test(html.replace(/<style[\s\S]*?<\/style>/gi, "")), /\/ 2/.test(html)], [false, true]);
  eq("a post is counted whatever its subject (a hiring post and a heat-wave tweet both appear)", [/We are hiring an analyst/.test(html), /Heat wave warning/.test(html)], [true, true]);
  eq("the report's only Claude call is the independent review", claudeCalls.every((c) => /independent auditor/i.test(c) || !c), true);
  eq("no trend summary is kept for All scopes (its trends come from the Interactive weeks)", (await Pipe.run({ ...cfg, SCOPE_KEYWORDS: [], AEO_QUERIES: [], resumeCheckpoint: AS.buildCheckpoint({ cfg, orgs: cfg.ORGS, from: cfg.DATE_FROM, to: cfg.DATE_TO, articles: [], social: social(), youtube: [], costTracker: deps.costTracker }) }, () => {})).trendSummary, undefined);

  // a template string that has changed is reported, never silently skipped
  const reworded = H.rewordHtml("<html>nothing the wording knows</html>");
  eq("a page without the template wording reports every missing string", reworded.missing.length, H.WORDING.length + 1);
  eq("every template wording the page needs is still found (the generator warns when one is not)", reportLogs.filter(([, m]) => /All scopes wording/.test(m)), []);

  // a failed report publishes nothing
  const bad = []; let err = null;
  try { await AS.run(cfg, () => {}, { ...deps, publish: async (...a) => { bad.push(a); return true; }, report: async () => { throw new Error("audit failed"); } }); } catch (e) { err = e; }
  eq("when the report fails its audit nothing is published", [bad.length, err && err.message], [0, "audit failed"]);

  // without a report dependency the run behaves as before (Interactive only)
  const only = []; const r2 = await AS.run(cfg, () => {}, { ...deps, report: undefined, publish: async (n, b, e) => { only.push(n); return true; } });
  eq("a run without the report step still publishes the dataset", [only.length, r2.reportName], [1, ""]);

  console.log(fail ? `${fail} FAILED` : "all passed"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
