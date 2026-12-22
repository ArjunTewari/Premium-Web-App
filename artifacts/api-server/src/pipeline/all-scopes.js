"use strict";
/**
 * all-scopes.js — the "All scopes" run: everything an organisation published in a period, on any subject, sorted into scopes.
 *
 * A subject run (air quality, climate, sustainability) can only look for one subject at a time. This run looks for ALL the
 * content instead and sorts it afterwards:
 *   1. social posts: each organisation's OWN LinkedIn, X, Instagram and YouTube posts of the period (own-account.js decides
 *      what is its own — a feed also shows posts other accounts wrote);
 *   2. articles: every article of the period on the ten fixed outlets (press and TV) that names the organisation, found by
 *      the organisation's name (exa-collector.js fetchOrgArticles), not by a subject's keywords;
 *   3. each post and article gets ONE scope - Air quality, Climate, Sustainability or Other - from Codex CLI
 *      (post-scopes.js); one that could not be labelled is never guessed, and the run then publishes nothing;
 *   4. the long report is built from the same data (Press + Social, the Client View layout; see all-scopes-html.js) and audited, and only
 *      then is the dataset published to the Interactive section (interactive/<name>.json + interactive/index.json).
 * No AI-assistant (AEO) measurement is used. Only real posts and articles: no placeholder articles.
 *
 * Everything that touches the network or the store is a dependency that can be replaced (tests do), see `deps` below.
 */

const S = require("./post-scopes");
const { interactiveName } = require("./report-naming");

const USD_TO_INR = 84;
const UNIT = { exaSearch: 0.04, apidirectCall: 0.01 }; // the same unit rates as a report's cost (pipeline.js)

function cancelled(cfg) {
  if (cfg.signal && cfg.signal.aborted) {
    const e = new Error("Run cancelled");
    e.code = "CANCELLED";
    throw e;
  }
}

/** One index entry for the Interactive list (what the tab shows before a dataset is opened). */
function indexEntry(name, ds, body) {
  const counts = Object.fromEntries(ds.scopes.map((s) => [s.id, ds.posts.filter((p) => p.s === s.id).length]));
  const articleCounts = Object.fromEntries(ds.scopes.map((s) => [s.id, ds.articles.filter((a) => a.s === s.id).length]));
  return {
    name,
    size: Math.round(Buffer.byteLength(body) / 1024),
    mtime: new Date().toISOString().slice(0, 16),
    dateFrom: ds.dateFrom, dateTo: ds.dateTo,
    orgs: ds.orgs.length, posts: ds.posts.length, articles: ds.articles.length,
    counts, articleCounts,
  };
}

/**
 * @param cfg  the run configuration: ORGS, DATE_FROM, DATE_TO, the ORG_*_HANDLES maps, APIDIRECT_KEY, YOUTUBE_KEY, EXA_API_KEY, signal
 * @param cb   log callback (message, level)
 * @param deps replaceable parts: { SocialER, YouTubeER, fetchOrgArticles, askClaude, publish, costTracker }
 *             publish(name, body, entry) → Promise<boolean>
 *             report(resumeCheckpoint) → Promise<{ htmlName }>  (optional; makes + audits + stores the long report; throws if it fails)
 * @returns { name, posts, articles, counts, costInr }
 */
async function run(cfg, cb = () => {}, deps = {}) {
  const orgs = cfg.ORGS || [];
  const from = cfg.DATE_FROM, to = cfg.DATE_TO;
  const SocialER = deps.SocialER || require("./social-er");
  const YouTubeER = deps.YouTubeER || require("./youtube-er");
  const fetchOrgArticles = deps.fetchOrgArticles || require("./exa-collector").fetchOrgArticles;
  const askClaude = deps.askClaude || require("./codex-cli").askChatGPT;
  const costTracker = deps.costTracker || require("./claude-client").costTracker;
  if (!deps.publish) throw new Error("No way to publish the dataset was given.");
  if (!orgs.length) throw new Error("Choose at least one organisation.");

  costTracker.apidirectCalls = 0;
  costTracker.exaSearches = 0;
  // the "all" framework makes every collector count every post whatever its subject (no subject filter)
  require("./frameworks").setActiveFramework("all");
  cancelled(cfg);

  // Save collected records before classification. A retry for the same
  // organisation set and dates can resume without calling paid collectors.
  const hash = require("node:crypto").createHash("sha256")
    .update(JSON.stringify([from, to, [...orgs].sort()])).digest("hex").slice(0, 24);
  const collectionName = `ALLSCOPE-${from}_${to}-${hash}.json.gz`;
  if (!deps.loadCollected || !deps.saveCollected) throw new Error("Durable All-Scope checkpoint storage is required.");
  // Check the single Codex sign-in before spending on collection.
  if (!deps.checkAuth) throw new Error("Codex sign-in check is required.");
  cb("CHECKPOINT · Checking Codex sign-in before collection", "head");
  await deps.checkAuth();
  const saved = await deps.loadCollected(collectionName);
  let social, youtube, posts, articles;
  if (saved) {
    const raw = JSON.parse(require("node:zlib").gunzipSync(saved).toString("utf8"));
    if (raw.version !== 1 || raw.key !== collectionName || !Array.isArray(raw.posts) || !Array.isArray(raw.articles))
      throw new Error("The saved All-Scope collection is invalid. No new fetch was started.");
    ({ social, youtube, posts, articles } = raw);
    cb(`CHECKPOINT · Resuming ${collectionName}; no collection API calls`, "ok");
  } else {
    // 1 — posts
    cb(`\nSTEP 1/4 — Social posts (own accounts): ${orgs.length} organisations · ${from} → ${to}`, "head");
    social = await SocialER.run(cfg, orgs, cb);
    cancelled(cfg);
    youtube = cfg.YOUTUBE_KEY ? await YouTubeER.run(cfg, orgs, cb) : [];
    if (!cfg.YOUTUBE_KEY) cb("  YouTube key not set — YouTube videos are not included", "warn");
    cancelled(cfg);
    // a platform whose collection failed or was cut short is said so in the log: its posts may be incomplete
    for (const r of social || []) {
      for (const [label, d] of [["LinkedIn", r.liData], ["X", r.twData], ["Instagram", r.igData]]) {
        if (d && d.failed) cb(`  ${r.org} · ${label}: collection failed (${d.failReason || "no reason given"}) — its posts may be missing`, "warn");
        else if (d && d.rawMeta && d.rawMeta.truncated) cb(`  ${r.org} · ${label}: cut short — older posts of the period may be missing`, "warn");
      }
    }
    for (const y of youtube || []) if (y.failed) cb(`  ${y.org} · YouTube: collection failed — its videos may be missing`, "warn");
    posts = S.collectPosts(social, from, to, youtube, cfg);
    cb(`  ${posts.length} own posts in the period`, posts.length ? "ok" : "warn");

    // 2 — articles, found by the organisation's name
    cb(`\nSTEP 2/4 — Articles naming each organisation (10 outlets, any subject)`, "head");
    articles = [];
    for (const org of orgs) {
      cancelled(cfg);
      try {
        for (const a of await fetchOrgArticles(cfg, org, cb)) articles.push({ org, kind: S.kindOfOutlet(a.source), outlet: a.source, date: a.date, title: a.title, url: a.url, text: a.text, source: a.source, scope: null, sample: false });
      } catch (e) {
        // an organisation whose search failed is reported, never silently counted as "no articles"
        throw new Error(`Article search failed for ${org}: ${e.message}`);
      }
    }
    cb(`  ${articles.length} articles in the period`, articles.length ? "ok" : "warn");


    const raw = { version: 1, key: collectionName, social, youtube, posts, articles };
    const compressed = require("node:zlib").gzipSync(Buffer.from(JSON.stringify(raw)));
    if (!(await deps.saveCollected(collectionName, compressed)))
      throw new Error("Collection checkpoint could not be saved. Classification was stopped.");
    cb(`CHECKPOINT · Saved ${collectionName} before classification`, "ok");
  }

  // 3 — scopes
  cb(`\nSTEP 3/4 - Sorting ${posts.length} posts and ${articles.length} articles into scopes (Codex)`, "head");
  cancelled(cfg);
  await S.labelPosts(posts, { askClaude, log: (m) => cb(m) });
  cancelled(cfg);
  await S.labelArticles(articles, { askClaude, log: (m) => cb(m) });

  const name = interactiveName({ dateFrom: from, dateTo: to, orgs: orgs.length });
  // Optional paid AEO collection is explicitly enabled at generation time only.
  // Existing installations keep their current no-probe behaviour by default.
  let scopeAeo;
  if (process.env.PREFETCH_SCOPE_AEO === "1") {
    scopeAeo = {};
    const si = require("./social-intelligence");
    const fw = require("./frameworks");
    for (const scope of ["air-quality", "climate", "sustainability"]) {
      cancelled(cfg);
      try {
        const queries = fw.getFramework(scope).aeoQuestionsReport;
        const result = await si.runAEO({ ...cfg, AEO_QUERIES: queries }, orgs, cb);
        const scores = {};
        for (const org of orgs) {
          const r = result[org];
          if (r && Object.keys(r.llmBreakdown || {}).length)
            scores[org] = { score: r.score, mentions: r.mentions, models: r.llmBreakdown };
        }
        if (Object.keys(scores).length) {
          // Answers are shared across organisations. Save each question/model once.
          const first = result[orgs[0]];
          const responses = Object.entries(first?.questionResults || {}).flatMap(([key, answers]) =>
            (answers || []).filter((a) => typeof a.text === "string" && a.text.trim()).map((a) => ({
              question: queries[Number(key.slice(1)) - 1] || key,
              model: a.llm, text: a.text.slice(0, 4000),
            })));
          scopeAeo[scope] = { source: "Collected with this run", scores, responses };
        }
      } catch (err) {
        cb(`Scope LLM collection failed for ${scope}: ${err.message}`, "warn");
      }
    }
  }
  const ds = S.buildDataset({ posts, articles, from, to, framework: "all", orgs: [...orgs], reportName: name, social, youtube, scopeAeo });
  if (ds.unlabelled) throw new Error(`${ds.unlabelled} posts or articles could not be given a scope (a Codex batch failed), so nothing was published. Run again.`);

  // 4 — the long report (same layout as a subject's Full report, Client View): built from the same data, so both agree.
  // It is audited by the report's own rules + independent review; if that fails nothing is published, not even the dataset.
  let report = null;
  if (deps.report) {
    cb(`\nSTEP 4/5 — Long report (Press + Social, audited)`, "head");
    cancelled(cfg);
    report = await deps.report(buildCheckpoint({ cfg, orgs, from, to, articles, social, youtube, costTracker }), scopeAeo);
    if (!report || !report.htmlName) throw new Error("The report could not be produced, so nothing was published.");
    ds.report = report.htmlName;
  }

  // publish the Interactive dataset
  cb(`\nSTEP ${deps.report ? "5/5" : "4/4"} — Publishing to the Interactive section`, "head");
  cancelled(cfg);
  const body = JSON.stringify(ds);
  const entry = indexEntry(name, ds, body);
  if (!(await deps.publish(name, body, entry))) throw new Error("The dataset was built but could not be stored (check the reports repository token). Nothing was published.");
  cb(`\n✓ Done — ${name}: ${ds.posts.length} posts · ${ds.articles.length} articles`, "ok");

  const usd = (costTracker.exaSearches || 0) * UNIT.exaSearch + (costTracker.apidirectCalls || 0) * UNIT.apidirectCall;
  return {
    name, reportName: report ? report.htmlName : "", posts: ds.posts.length, articles: ds.articles.length, counts: entry.counts, articleCounts: entry.articleCounts,
    costInr: Math.round(usd * USD_TO_INR * 100) / 100,
  };
}

/**
 * What the report generator needs, in the form it already resumes from (checkpoint.js): the articles and their scope (the scope
 * stands in for the air-quality sub-topic, so the Topic Ownership Map is by scope), the social and YouTube results, and no AI-assistant
 * probes (All scopes does not measure them). The generator then runs its normal scoring, layout, audit and review on it.
 */
function buildCheckpoint({ cfg, orgs, from, to, articles, social, youtube, costTracker }) {
  const Checkpoint = require("./checkpoint");
  const label = Object.fromEntries(S.SCOPES.map((s) => [s.id, s.label]));
  const arts = {}, cls = {};
  for (const org of orgs) {
    const mine = articles.filter((a) => a.org === org);
    arts[org] = mine.map((a) => ({ title: a.title, url: a.url, source: a.source, date: a.date, fullText: a.text, snippet: a.text }));
    cls[org] = mine.map((a, index) => ({ index, outlet: a.source, date: a.date, aq_relevant: true, aq_subtopic: a.scope, citation_quality: label[a.scope] || a.scope }));
  }
  const aeoResults = Object.fromEntries(orgs.map((o) => [o, { score: 0, mentions: 0, llmBreakdown: {}, topResponse: "", questionResults: {} }]));
  const fp = Checkpoint.fingerprint({ ORGS: orgs, DATE_FROM: from, DATE_TO: to, SCOPE_KEYWORDS: [], AEO_QUERIES: [] }, "all");
  const state = { arts, cls, exaWhiteSpace: [], aeoResults, aeoQueriesUsed: [], socialERResults: social || [], youtubeERResults: youtube || [] };
  const cost = { apidirectCalls: costTracker.apidirectCalls || 0, exaSearches: costTracker.exaSearches || 0 };
  return Checkpoint.unpack(Checkpoint.pack(fp, state, cost));
}

module.exports = { run, indexEntry, buildCheckpoint };
