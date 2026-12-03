// Run: node tests/all-scopes.test.cjs. No network: every outside part (social collection, Exa, Claude, the store) is replaced.
// The All scopes run: own posts + articles that name the organisation, each given one scope, published to Interactive.
const path = require("path");
const P = (f) => path.join(__dirname, "..", "src", "pipeline", f);
const { run } = require(P("all-scopes.js"));
const S = require(P("post-scopes.js"));
let fail = 0; const eq = (n, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) fail++; console.log(ok ? "PASS" : "FAIL", n, ok ? "" : `\n  got ${JSON.stringify(g)}\n  want ${JSON.stringify(w)}`); };

const cfg = { ORGS: ["Alpha", "Beta"], DATE_FROM: "2026-11-23", DATE_TO: "2026-11-29", YOUTUBE_KEY: "k", ORG_TW_HANDLES: { Alpha: "alpha_org", Beta: "beta_org" } };
const li = (url, text, date) => ({ url, text, date, likes: 1, comments: 0, shares: 0 });
const social = [
  { org: "Alpha", liData: { rawPosts: [li("https://li/a1", "Clean air drive", "2026-11-24 09:00:00"), li("https://li/a-old", "Old post", "2026-10-01 09:00:00")] }, twData: { rawTweets: [{ url: "https://x/a1", text: "Heat wave warning", date: "2026-11-25 10:00:00", author: "alpha_org", likes: 2, replies: 0, retweets: 0, views: 5 }] }, igData: { rawPosts: [] } },
  { org: "Beta", liData: { rawPosts: [] }, twData: { rawTweets: [] }, igData: { rawPosts: [] } },
];
const youtube = [{ org: "Alpha", videos: [{ title: "Hiring: analyst", url: "https://yt/a1", publishedAt: "2026-11-26T08:00:00Z", views: 9 }] }, { org: "Beta", videos: [] }];
const arts = {
  Alpha: [
    { org: "Alpha", title: "Alpha on smog", url: "https://ndtv/1", source: "NDTV", date: "2026-11-24", text: "Alpha says smog" },
    { org: "Alpha", title: "Alpha climate study", url: "https://toi/1", source: "Times of India", date: "2026-11-27", text: "study" },
  ],
  Beta: [],
};

// the labeller answers by the keywords in each line, so a test can see what it was asked
const askClaude = async (prompt) => {
  const rows = [...prompt.matchAll(/^\[(\d+)\] (.*)$/gm)];
  return JSON.stringify(rows.map((m) => ({ i: Number(m[1]), s: /smog|Clean air/i.test(m[2]) ? "AQ" : /climate|Heat/i.test(m[2]) ? "CL" : "OT" })));
};
const mkDeps = (over = {}) => {
  const published = [];
  return {
    published,
    deps: {
      SocialER: { run: async () => social },
      YouTubeER: { run: async () => youtube },
      fetchOrgArticles: async (_c, org) => arts[org],
      askClaude,
      costTracker: { apidirectCalls: 0, exaSearches: 0 },
      publish: async (name, body, entry) => { published.push({ name, body, entry }); return true; },
      ...over,
    },
  };
};

(async () => {
  const logs = [];
  const { deps, published } = mkDeps();
  deps.costTracker = { apidirectCalls: 0, exaSearches: 0 };
  deps.SocialER = { run: async () => { deps.costTracker.apidirectCalls = 6; return social; } };
  deps.fetchOrgArticles = async (_c, org) => { deps.costTracker.exaSearches++; return arts[org]; };
  const r = await run(cfg, (m) => logs.push(m), deps);

  eq("one dataset is published under the all-scope name", [published.length, published[0].name], [1, "All-Scope-1-week-29Nov2026-Wk47-2orgs.json"]);
  const ds = JSON.parse(published[0].body);
  eq("posts in the period only, own accounts, every platform", ds.posts.map((p) => `${p.o}/${p.p}/${p.s}`).sort(), ["Alpha/li/air-quality", "Alpha/x/climate", "Alpha/yt/other"]);
  eq("articles are the real ones found by name, each with a scope and no placeholder", ds.articles.map((a) => `${a.o}/${a.k}/${a.s}${a.z ? "/z" : ""}`).sort(), ["Alpha/press/climate", "Alpha/tv/air-quality"]);
  eq("nothing is left without a scope", ds.unlabelled, 0);
  eq("it is an all-subject dataset of both organisations", [ds.framework, ds.orgs], ["all", ["Alpha", "Beta"]]);
  eq("the index line carries the counts the Interactive list shows", [published[0].entry.posts, published[0].entry.articles, published[0].entry.counts, published[0].entry.articleCounts.climate], [3, 2, { "air-quality": 1, climate: 1, sustainability: 0, other: 1 }, 1]);
  eq("the result reports the name, the counts and the cost (6 APIdirect + 2 Exa)", [r.name, r.posts, r.articles, r.costInr], ["All-Scope-1-week-29Nov2026-Wk47-2orgs.json", 3, 2, Math.round((6 * 0.01 + 2 * 0.04) * 84 * 100) / 100]);

  // a failed Claude batch → nothing is published, nothing guessed
  const bad = mkDeps({ askClaude: async () => "not json" });
  let err = null; try { await run(cfg, () => {}, bad.deps); } catch (e) { err = e; }
  eq("posts that cannot be labelled stop the run before anything is published", [bad.published.length, /could not be given a scope/.test(err && err.message)], [0, true]);

  // a failed article search for one organisation is an error, not "no articles"
  const noArt = mkDeps({ fetchOrgArticles: async (_c, org) => { if (org === "Beta") throw new Error("Exa 500"); return arts[org]; } });
  err = null; try { await run(cfg, () => {}, noArt.deps); } catch (e) { err = e; }
  eq("a failed article search names the organisation and publishes nothing", [noArt.published.length, /Article search failed for Beta/.test(err && err.message)], [0, true]);

  // a store that cannot save → an error
  const noStore = mkDeps({ publish: async () => false });
  err = null; try { await run(cfg, () => {}, noStore.deps); } catch (e) { err = e; }
  eq("a dataset that could not be stored is an error", /could not be stored/.test(err && err.message), true);

  // cancellation
  const ctl = new AbortController(); ctl.abort();
  const stopped = mkDeps();
  err = null; try { await run({ ...cfg, signal: ctl.signal }, () => {}, stopped.deps); } catch (e) { err = e; }
  eq("a cancelled run stops with the CANCELLED code and publishes nothing", [err && err.code, stopped.published.length], ["CANCELLED", 0]);

  // a platform that failed is said in the log, not silently dropped
  const warnLogs = [];
  const failing = mkDeps({ SocialER: { run: async () => [{ ...social[0], liData: { rawPosts: [], failed: true, failReason: "timeout" } }, social[1]] } });
  await run(cfg, (m, lvl) => warnLogs.push([lvl, m]), failing.deps);
  eq("a failed platform collection is logged as a warning", warnLogs.some(([l, m]) => l === "warn" && /Alpha · LinkedIn: collection failed \(timeout\)/.test(m)), true);

  // article labelling: cache by url, unlabelled stays null
  const cache = {}; const a1 = [{ org: "A", source: "NDTV", title: "smog", url: "u1", text: "" }];
  await S.labelArticles(a1, { askClaude, cache });
  eq("labelArticles sets the scope and remembers it by url", [a1[0].scope, cache.u1], ["air-quality", "air-quality"]);
  const a2 = [{ org: "A", source: "NDTV", title: "x", url: "u2", text: "" }];
  await S.labelArticles(a2, { askClaude: async () => "garbage", cache: {} });
  eq("labelArticles leaves an unlabellable article null (never guessed)", a2[0].scope, null);

  console.log(fail ? `${fail} FAILED` : "all passed"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
