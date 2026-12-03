'use strict';
/**
 * apidirect-collector.js — Social AQ Presence via APIdirect.io
 *
 * Replaces: x-collector.js, instagram-collector.js, Serper social fallbacks
 * Platforms: LinkedIn · Twitter/X · Instagram
 * YouTube subscriber count also fetched here via APIdirect channels endpoint.
 *
 * Engagement Rate (ER) definitions:
 *   LinkedIn ER  = (likes + comments + shares) / posts * (if no followers)
 *                  OR (likes + comments + shares) / followers * 100
 *   Twitter ER   = (likes + replies + retweets) / followers * 100
 *   Instagram ER = (likes + comments) / followers * 100
 *
 * Returns per-org: { org, li, tw, ig, yt } where each platform block has:
 *   postCount, totalLikes, totalComments, totalShares/totalRetweets,
 *   totalViews, followers, er (%), topPosts [{url, snippet, likes, ...}]
 */

const axios = require('axios');
const fs    = require('fs');
const path  = require('path');
const { costTracker } = require('./claude-client');

const BASE = 'https://apidirect.io/v1';

// ── LinkedIn company_id persistent cache ──────────────────────────────────────
// Stored in linkedin-company-id-cache.json next to this file.
// Structure: { "<normalised company URL>": { company_id, name, cachedAt } }
// The linkedin/company resolution call costs ~$0.006 and is idempotent, so
// caching it means it runs once per org ever, not once per report run.
const CACHE_FILE = process.env.LINKEDIN_CACHE_FILE || path.join(__dirname, 'linkedin-company-id-cache.json');

let _companyIdCache = null;

function loadCompanyIdCache() {
  if (_companyIdCache) return _companyIdCache;
  try {
    _companyIdCache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    _companyIdCache = {};
  }
  return _companyIdCache;
}

function saveCompanyIdCache() {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(_companyIdCache, null, 2), 'utf8');
  } catch (e) {
    // Non-fatal — next run will just re-resolve
    console.warn('[apidirect] could not save company_id cache:', e.message);
  }
}

/** Normalise a LinkedIn company URL to a cache key (lowercase, no trailing slash). */
function normaliseLiUrl(url) {
  return url.toLowerCase().replace(/\/+$/, '');
}

/**
 * Resolve a LinkedIn company URL to { company_id, name, followers }.
 * Returns the cached value immediately if already known (and it already has a
 * followers count); otherwise calls the APIdirect linkedin/company endpoint,
 * stores the result, and returns it.
 *
 * Follower counts are cached alongside company_id (same $0.006 call — no
 * extra cost). Entries cached before this field existed are missing
 * `followers`, so they're transparently re-fetched once to backfill it.
 */
async function resolveCompanyId(companyUrl, apiKey, cb) {
  const cache = loadCompanyIdCache();
  const key   = normaliseLiUrl(companyUrl);

  if (cache[key] && typeof cache[key].followers === 'number') {
    cb?.(`  [APIdirect/LI] company_id=${cache[key].company_id} (${cache[key].name}), ${cache[key].followers.toLocaleString()} followers — from cache`);
    return cache[key];
  }

  const data = await apiFetch('linkedin/company', { url: companyUrl }, apiKey);
  if (!data.company_id) throw new Error('linkedin/company returned no company_id');

  const entry = {
    company_id: data.company_id,
    name: data.name || companyUrl,
    followers: typeof data.followers === 'number' ? data.followers : 0,
    cachedAt: new Date().toISOString(),
  };
  cache[key] = entry;
  _companyIdCache = cache;
  saveCompanyIdCache();

  cb?.(`  [APIdirect/LI] company_id=${entry.company_id} (${entry.name}), ${entry.followers.toLocaleString()} followers — resolved & cached`);
  return entry;
}
// Base AQ keywords. 'pollution' removed — bare substring matches water/noise/soil/light
// pollution and produces false positives; 'air pollution' in the list already covers the AQ case.
const FW = require('./frameworks');
const AQ_KW_BASE = [];;

// Hardcoded topic columns used as LinkedIn search queries and Instagram local filter.
// Each entry maps to exactly one column in the Social AQ report table.
const AQ_KEYWORDS_SEARCH = [];
FW.onFrameworkChange((fw) => {
  FW.replaceInPlace(AQ_KW_BASE, fw.postFilterTerms);
  FW.replaceInPlace(AQ_KEYWORDS_SEARCH, fw.socialSearchKeywords);
});;

// Merge base keywords with user-supplied SCOPE_KEYWORDS (lowercased, deduplicated).
function buildAqKeywords(scopeKeywords) {
  const extra = Array.isArray(scopeKeywords)
    ? scopeKeywords.map(k => k.toLowerCase().trim()).filter(Boolean)
    : [];
  return [...new Set([...AQ_KW_BASE, ...extra])];
}

function isAQ(text, aqKw) {
  if ((FW.getActiveFramework() || {}).countEveryPost) return true; // All scopes: a post counts whatever it is about
  const t = (text || '').toLowerCase();
  return FW.matchedTerms(t, aqKw || AQ_KW_BASE).length > 0;
}

// ── Adaptive per-endpoint concurrency gate ──────────────────────────────────
// APIdirect caps each endpoint at 3 concurrent requests. We start at 2 for
// headroom and ADAPT DOWN to 1 (serial) the instant an endpoint returns 429,
// so the agent backs off on its own instead of repeatedly slamming the limit.
// Each endpoint throttles independently; gating at this single choke point
// means every caller — fetchers, pagination loops, sentinel retries — inherits
// the throttle automatically.
const START_CONCURRENCY = 2;
const MIN_CONCURRENCY = 1;
const RATE_RETRY_DELAYS = [1500, 4000, 8000]; // backoff on 429 before giving up
// Non-429 transient failures — request timeouts, dropped sockets, 5xx — get their
// own short backoff retries. APIdirect's Instagram/LinkedIn scrapers occasionally
// blow past the per-request ceiling or reset the connection mid-response; one or
// two retries clears almost all of these, and it's the difference between an org
// showing real numbers and an "unavailable" cell. 429s keep the throttle-down
// path above (retrying those without backing off just burns quota).
const TRANSIENT_RETRY_DELAYS = [2000, 5000];
const endpointGates = new Map(); // endpoint -> { active, limit, queue }
// Calls made this run, per endpoint, so the run log shows where the money went.
const usageByEndpoint = new Map();

let _log = null;
function setLogger(cb) { _log = cb; }

function gateFor(endpoint) {
  let g = endpointGates.get(endpoint);
  if (!g) { g = { active: 0, limit: START_CONCURRENCY, queue: [] }; endpointGates.set(endpoint, g); }
  return g;
}
// Reset adaptive limits at the start of each run so a new report begins with
// full headroom (runs are sequential, so gates are idle between them).
function resetGates() {
  for (const g of endpointGates.values()) { g.limit = START_CONCURRENCY; }
}
function acquireGate(endpoint) {
  const g = gateFor(endpoint);
  if (g.active < g.limit) { g.active++; return Promise.resolve(); }
  return new Promise(res => g.queue.push(res));
}
function releaseGate(endpoint) {
  const g = gateFor(endpoint);
  g.active--;
  // Wake as many waiters as the (possibly reduced) limit now allows.
  while (g.active < g.limit && g.queue.length) { g.active++; g.queue.shift()(); }
}
// Agent-visible adaptation: a 429 means we're over the endpoint's ceiling, so
// permanently lower this endpoint's concurrency for the rest of the run.
function throttleDown(endpoint) {
  const g = gateFor(endpoint);
  if (g.limit > MIN_CONCURRENCY) {
    g.limit -= 1;
    _log?.(`  [APIdirect] concurrency limit hit on /${endpoint} → throttling to ${g.limit} concurrent for rest of run`, 'warn');
  }
}

async function apiFetch(endpoint, params, apiKey, opts = {}) {
  const url = `${BASE}/${endpoint}`;
  // Per-request ceiling. Defaults to 30s; callers raise it for known-slow
  // endpoints (instagram/user/posts pulling several pages in one shot). Covers
  // only the HTTP call — gate-queue waiting happens before axios starts, so it
  // isn't counted here.
  const timeout = opts.timeout || 30000;
  await acquireGate(endpoint);
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const { data } = await axios.get(url, {
          params,
          headers: { 'X-API-Key': apiKey },
          timeout,
        });
        costTracker.apidirectCalls++;
        usageByEndpoint.set(endpoint, (usageByEndpoint.get(endpoint) || 0) + 1);
        return data;
      } catch (e) {
        const status = e.response?.status;
        const msg = e.response?.data?.error || e.message;
        if (status === 429) {
          throttleDown(endpoint); // adapt globally, not just retry this one call
          if (attempt < RATE_RETRY_DELAYS.length) {
            await new Promise(r => setTimeout(r, RATE_RETRY_DELAYS[attempt]));
            continue;
          }
        } else {
          // Retry timeouts / dropped sockets / 5xx a couple of times before
          // giving up — these are transient and usually clear on the next try.
          const isTimeout = e.code === 'ECONNABORTED' || /timeout|timed out/i.test(msg);
          const isNet = ['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EAI_AGAIN', 'ENOTFOUND', 'EPIPE'].includes(e.code);
          const is5xx = typeof status === 'number' && status >= 500 && status <= 599;
          if ((isTimeout || isNet || is5xx) && attempt < TRANSIENT_RETRY_DELAYS.length) {
            const wait = TRANSIENT_RETRY_DELAYS[attempt];
            _log?.(`  [APIdirect] /${endpoint} ${status || e.code || 'timeout'} — retry ${attempt + 1}/${TRANSIENT_RETRY_DELAYS.length} in ${wait}ms`, 'warn');
            await new Promise(r => setTimeout(r, wait));
            continue;
          }
        }
        const err = new Error(`APIdirect /${endpoint}: ${msg}`);
        err.status = status;
        err.code = require('./sentinel').classifyError({ status, message: msg });
        throw err;
      }
    }
  } finally {
    releaseGate(endpoint);
  }
}

// Failure result — same metric shape as EMPTY but carries the failure so the
// report can render "unavailable" instead of a confident zero.
function failResult(EMPTY, e) {
  return {
    ...EMPTY,
    failed: true,
    failReason: e.code || require('./sentinel').classifyError(e),
    failMessage: e.message,
  };
}

// Per-post averaged Engagement Rate:
//   per-post ER = engagement_i × 100 / followers, averaged over all posts
//   = totalEngagement × 100 / (followers × postCount)
// (The old formula divided total engagement by followers once, inflating ER by ×postCount.)
function er(totalEngagement, followers, postCount) {
  if (followers > 0 && postCount > 0)
    return +((totalEngagement / postCount) / followers * 100).toFixed(3);
  if (postCount > 0) return +(totalEngagement / postCount).toFixed(2); // avg engagement/post (no followers)
  return 0;
}

// ── Date parsing + range filter ───────────────────────────────────────────────
function parseDate(s) {
  if (s == null) return null;
  if (typeof s === 'number') return new Date(s < 1e12 ? s * 1000 : s);
  const str = String(s).trim();
  if (!str) return null;
  if (/^\d{10,13}$/.test(str)) { const n = +str; return new Date(n < 1e12 ? n * 1000 : n); }
  // relative ("2 days ago", "3 hrs", "5 months ago")
  const rel = str.match(/(\d+)\s*(sec|min|hour|hr|day|week|wk|month|mon|year|yr)/i);
  if (rel) {
    const n = +rel[1], u = rel[2].toLowerCase(), d = new Date();
    if (u.startsWith('sec')) d.setSeconds(d.getSeconds() - n);
    else if (u.startsWith('min')) d.setMinutes(d.getMinutes() - n);
    else if (u.startsWith('h')) d.setHours(d.getHours() - n);
    else if (u.startsWith('d')) d.setDate(d.getDate() - n);
    else if (u.startsWith('w')) d.setDate(d.getDate() - n * 7);
    else if (u.startsWith('mon')) d.setMonth(d.getMonth() - n);
    else if (u.startsWith('year') || u.startsWith('yr')) d.setFullYear(d.getFullYear() - n);
    return d;
  }
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

// Keep posts within [from, to]. Unparseable dates are kept (avoids dropping
// everything when the API date format is unexpected).
function inDateRange(dateVal, from, to) {
  if (!from && !to) return true;
  const d = parseDate(dateVal);
  if (!d) return true;
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

// Returns the oldest date found in a batch of posts, given one or more date field names.
function oldestInBatch(batch, ...fields) {
  let oldest = null;
  for (const p of batch) {
    for (const f of fields) {
      const d = parseDate(p[f]);
      if (d && (!oldest || d < oldest)) oldest = d;
    }
  }
  return oldest;
}

// ── LinkedIn ─────────────────────────────────────────────────────────────────
// New approach (2026-07): instead of paginating the org's full timeline via
// linkedin/company/posts (which cost ~$0.40+/org to reach a Feb start date),
// we:
//   1. Call linkedin/company once to resolve the numeric company_id
//   2. For each of the 21 hardcoded AQ keywords call linkedin/posts with
//      from_company=<id> + sort_by=most_recent, stopping per-keyword as soon
//      as the oldest post on a page predates dateFrom
//   3. Deduplicate by URL across keywords, merging keywords_found
// This keeps cost to ~$0.15–0.25/org regardless of posting frequency.
//
// Person profiles (/in/ URLs) are supported via the `author` param instead.
// ── LinkedIn: read the company's own posts instead of 21 keyword searches ────
// The keyword search cost 21+ calls per organisation (the largest part of a run's
// APIdirect bill) and, like the X search, is not exhaustive: it reported zero for
// organisations that had posted. A company page's posts are listed newest first
// (10 a page), so the report window is read in a few pages and filtered locally
// with the same keyword rule.
//   LI_MODE = timeline (default; falls back to the keyword search if the read fails) | search
//   LI_TIMELINE_PAGES = page limit per company (default 10, 10 posts a page)
function linkedinMode() {
  return String(process.env.LI_MODE || 'timeline').toLowerCase() === 'search' ? 'search' : 'timeline';
}
const LI_TIMELINE_MAX_PAGES = Math.max(1, parseInt(process.env.LI_TIMELINE_PAGES || '10', 10) || 10);

// The post's own text only (see keywordsInText): a title can carry the company's name.
function liPostText(post) {
  return String(post.text || post.snippet || post.title || '').normalize('NFKC').toLowerCase();
}
function liHasTerm(postText, k) { return termInText(postText, k); }

async function fetchLinkedInTimeline(companyUrl, dateRange, apiKey) {
  const out = [];
  const seen = new Set();
  let pages = 0;
  let exhausted = false;
  for (let page = 1; page <= LI_TIMELINE_MAX_PAGES; page++) {
    const r = await apiFetch('linkedin/company/posts', { url: companyUrl, page }, apiKey);
    const batch = Array.isArray(r?.posts) ? r.posts : Array.isArray(r?.data) ? r.data : Array.isArray(r?.items) ? r.items : null;
    // No list at all is a failed read, never "no posts" — the caller falls back.
    if (!batch) throw new Error('linkedin/company/posts returned no post list');
    if (!batch.length) { exhausted = true; break; }
    pages++;
    let fresh = 0;
    for (const post of batch) {
      const key = OWN.liPostKey(post); // one post whichever of its addresses LinkedIn returned
      if (seen.has(key)) continue;
      seen.add(key); out.push(post); fresh++;
    }
    if (fresh === 0) { exhausted = true; break; } // a repeated page
    const newest = newestInBatch(batch, 'date');
    if (dateRange?.from && newest && newest < dateRange.from) { exhausted = true; break; }
  }
  // Posts that cannot be placed in time cannot be placed in the window.
  const undated = out.filter(p => !parseDate(p.date)).length;
  if (out.length && undated / out.length > 0.5) throw new Error('linkedin/company/posts returned posts without dates');
  return { posts: out, pages, capHit: !exhausted };
}

async function fetchLinkedIn(org, liHandle, apiKey, dateRange, aqKw, cb) {
  const EMPTY = { postCount: 0, totalLikes: 0, totalComments: 0, totalShares: 0, totalViews: 0, followers: 0, er: 0, topPosts: [] };
  const handle = liHandle ? liHandle.replace(/^@/, '').trim() : null;
  if (!handle) {
    cb?.(`  [APIdirect/LI] ${org}: no official handle — skipped`, 'warn');
    return { ...EMPTY, noHandle: true };
  }

  // ── Step 1: resolve filter param (company_id or author URL) ──
  const isPersonUrl = handle.includes('/in/') && !handle.includes('/company/');
  const isSchoolUrl = handle.includes('/school/');
  if (isSchoolUrl) {
    cb?.(`  [APIdirect/LI] ${org}: school page not supported by API — skipped`, 'warn');
    return { ...EMPTY, noHandle: true };
  }
  let filterParam;
  let companyUrl = null;
  let followers = 0;
  try {
    if (isPersonUrl) {
      const profileUrl = handle.startsWith('http') ? handle : `https://www.linkedin.com/in/${handle}`;
      filterParam = { author: profileUrl };
      cb?.(`  [APIdirect/LI] ${org}: person profile detected, using author filter`);
      // linkedin/company only resolves company pages — person profiles have
      // no follower count available via this endpoint, so ER falls back to
      // avg-engagement-per-post for these.
    } else {
      companyUrl = handle.startsWith('http') ? handle : `https://www.linkedin.com/company/${handle}`;
      const { company_id, name, followers: liFollowers } = await resolveCompanyId(companyUrl, apiKey,
        (msg) => cb?.(`  [APIdirect/LI] ${org}: ${msg.replace(/^\s+\[APIdirect\/LI\]\s*/, '')}`));
      filterParam = { from_company: String(company_id) };
      followers = liFollowers || 0;
      cb?.(`  [APIdirect/LI] ${org}: using company_id=${company_id} (${name}), ${followers.toLocaleString()} followers`);
    }
  } catch (e) {
    cb?.(`  [APIdirect/LI] ${org}: could not resolve profile — ${e.message}`, 'warn');
    return failResult(EMPTY, e);
  }

  // ── Step 2: search per keyword, deduplicate ──
  // seen: url → { post, keywords: Set<string> }

  const MAX_PAGES_PER_KW = 5;
  let source = 'search', timelinePages = 0, capHit = false, searchFallback = false;

  // Raw = every post of the window, before the keyword rule (so the rule can be applied again later).
  const raw = new Map();
  const addRaw = (post) => { const key = OWN.liPostKey(post); if (!raw.has(key)) raw.set(key, post); };

  if (companyUrl && linkedinMode() === 'timeline') {
    try {
      const tl = await fetchLinkedInTimeline(companyUrl, dateRange, apiKey);
      timelinePages = tl.pages; capHit = tl.capHit;
      for (const post of tl.posts) {
        if (!parseDate(post.date) || !inDateRange(post.date, dateRange?.from, dateRange?.to)) continue;
        addRaw(post);
      }
      source = 'timeline';
      if (capHit) cb?.(`  [APIdirect/LI] ${org}: stopped at the page limit — the count may be lower than the true number`, 'warn');
    } catch (e) {
      searchFallback = true;
      raw.clear();
      cb?.(`  [APIdirect/LI] ${org}: reading the company's posts failed (${e.message}) — using the keyword search instead`, 'warn');
    }
  }

  if (source !== 'timeline') {
    for (const keyword of AQ_KEYWORDS_SEARCH) {
      for (let page = 1; page <= MAX_PAGES_PER_KW; page++) {
        let data;
        try {
          data = await apiFetch('linkedin/posts', { query: keyword, sort_by: 'most_recent', page, ...filterParam }, apiKey);
        } catch (e) {
          cb?.(`  [APIdirect/LI] ${org} "${keyword}" p${page}: ${e.message}`, 'warn');
          break;
        }
        const batch = data.posts || [];
        if (!batch.length) break;
        for (const post of batch) {
          if (inDateRange(post.date, dateRange?.from, dateRange?.to)) addRaw(post);
        }
        // Stop paginating this keyword once we've passed the date window start
        const oldest = oldestInBatch(batch, 'date');
        if (dateRange?.from && oldest && oldest < dateRange.from) break;
      }
    }
  }

  return buildLinkedInResult({ org, followers, raw: [...raw.values()], source, timelinePages, capHit, searchFallback, aqKw, cb, liSlug: handle });
}

// The counting rule, engagement and top posts. Pure given its inputs: the same function
// re-counts saved posts (reprocessLinkedIn) without any API call.
function buildLinkedInResult({ org, followers, raw, source, timelinePages, capHit, searchFallback, aqKw, cb, liSlug }) {
  // The same message posted twice (two activity ids, identical text and identical engagement) is one post. Excluding a post
  // therefore excludes its copies too: leaving them in made the copy count the moment its twin was left out (30 Oct, RaahGiri).
  // The same post under two addresses (/posts/… and /feed/update/urn:li:activity:…) is one post. Saved data from before this was
  // checked can hold both, so it is applied here too, where saved posts are counted again.
  { const seenIds = new Set(); raw = raw.filter((p) => { const k = OWN.liPostKey(p); if (seenIds.has(k)) return false; seenIds.add(k); return true; }); }
  const messageKey = (post) => `${liPostText(post).replace(/\s+/g, ' ').trim().slice(0, 200)}|${post.likes || 0}|${post.comments || 0}|${post.shares || 0}`;
  const excludedMessages = new Set(raw.filter((p) => !notExcluded(p)).map(messageKey));
  raw = raw.filter((p) => notExcluded(p) && !excludedMessages.has(messageKey(p)));
  const ownSplit = gateOwn('li', 'LI', org, raw, { liSlug }, cb);
  raw = ownSplit.own;
  const terms = [...new Set([...AQ_KEYWORDS_SEARCH, ...(aqKw || AQ_KW_BASE)])];
  const entries = [];
  const sameMessage = new Set();
  let duplicatesRemoved = 0;
  for (const post of raw) {
    const kws = keywordsInText(String(post.text || post.snippet || post.title || ''), terms);
    if (!kws.length) continue;
    // The same message posted twice (two activity ids, identical text and identical engagement) is
    // one post, not two: counting both doubled an organisation's posts and engagement.
    const msgKey = messageKey(post);
    if (sameMessage.has(msgKey)) { duplicatesRemoved++; continue; }
    sameMessage.add(msgKey);
    entries.push({ post, keywords: new Set(kws) });
  }
  const droppedNoKeyword = raw.length - entries.length - duplicatesRemoved;
  if (duplicatesRemoved > 0) cb?.(`  [APIdirect/LI] ${org}: ${duplicatesRemoved} post(s) repeating another post's text and engagement counted once`, 'warn');
  const posts   = entries.map(e => e.post);

  const totalLikes    = posts.reduce((s, p) => s + (p.likes    || 0), 0);
  const totalComments = posts.reduce((s, p) => s + (p.comments || 0), 0);
  const totalShares   = posts.reduce((s, p) => s + (p.shares   || 0), 0);
  const totalEngage   = totalLikes + totalComments + totalShares;

  const topPosts = [...entries]
    .sort((a, b) => {
      const ea = (a.post.likes || 0) + (a.post.comments || 0) + (a.post.shares || 0);
      const eb = (b.post.likes || 0) + (b.post.comments || 0) + (b.post.shares || 0);
      return eb - ea;
    })
    .map(({ post, keywords }) => ({
      url:            post.url || '',
      snippet:        String(post.text || post.snippet || post.title || '').slice(0, 250),
      author:         post.author || '',
      likes:          post.likes    || 0,
      comments:       post.comments || 0,
      shares:         post.shares   || 0,
      date:           post.date     || '',
      keywords_found: [...keywords],
    }));

  const erVal = er(totalEngage, followers, posts.length);
  cb?.(`  [APIdirect/LI] ${org}: ${posts.length} AQ posts (${source === 'timeline' ? `company posts, ${timelinePages} page${timelinePages === 1 ? '' : 's'}` : `${AQ_KEYWORDS_SEARCH.length} keyword searches`}), ${totalEngage} engagements${followers > 0 ? `, ${followers.toLocaleString()} followers` : ''}, ER=${erVal}${followers > 0 ? '%' : ''}`, posts.length > 0 ? 'ok' : 'warn');
  if (droppedNoKeyword > 0) cb?.(`  [APIdirect/LI] ${org}: ${droppedNoKeyword} post(s) of the window left out — their text has none of the keywords`);
  return {
    postCount: posts.length, totalLikes, totalComments, totalShares, totalViews: 0, followers, er: erVal, topPosts,
    fetched: raw.length, inRangeCount: posts.length, droppedNoKeyword, duplicatesRemoved, source, timelinePages, capHit, searchFallback,
    rawPosts: raw.map(slimLinkedInPost), droppedNotOwn: ownSplit.notOwn.length, rawNotOwn: ownSplit.notOwn.map(slimLinkedInPost),
    rawMeta: { followers, source, timelinePages, capHit, searchFallback, liSlug: liSlug || '' },
  };
}

function slimLinkedInPost(p) {
  return {
    url: p.url || '', text: String(p.text || p.snippet || p.title || '').slice(0, 1500), date: p.date || '',
    likes: p.likes || 0, comments: p.comments || 0, shares: p.shares || 0, author: p.author || '',
  };
}

/** Count a saved LinkedIn result again under the current rules, from its saved posts. No API call. */
function reprocessLinkedIn(org, d, aqKw, cb) {
  if (!d || !Array.isArray(d.rawPosts) || !d.rawMeta) return d;
  const m = d.rawMeta;
  return buildLinkedInResult({ org, followers: m.followers ?? d.followers ?? 0, raw: [...d.rawPosts, ...(d.rawNotOwn || [])], source: m.source, timelinePages: m.timelinePages, capHit: m.capHit, searchFallback: m.searchFallback, aqKw, cb, liSlug: m.liSlug });
}

// Identity of a tweet, so the same tweet returned twice is counted once.
function tweetKey(t) {
  const id = t.id_str || t.id || t.tweet_id || t.rest_id;
  if (id) return String(id);
  const m = /status\/(\d+)/.exec(t.url || t.link || '');
  if (m) return m[1];
  return `${t.date || t.created_at || ''}|${(t.text || t.snippet || t.title || '').slice(0, 120)}`;
}

// Posts the independent review named as not being about the subject. They are left out of every count, and the
// report says how many were left out. Set by the re-count before it builds a result.
let excludedPosts = new Set();
function setExcludedPosts(urls) { excludedPosts = new Set(urls || []); }
const notExcluded = (p) => !(p && p.url && excludedPosts.has(p.url));

// Only the organisation's own posts count. A feed also shows posts written by other accounts (Instagram collabs,
// LinkedIn reposts and staff posts); those are set aside here, and kept apart in the saved data so a later re-count
// can look at them again. The handles come from the run's settings; a post whose author cannot be told is kept.
const OWN = require('./own-account');
let ownCfg = {};
function setOwnAccountConfig(cfg) { ownCfg = cfg || {}; }
function gateOwn(platform, tag, org, posts, meta, cb) {
  const { own, notOwn } = OWN.splitOwn(platform, posts, org, ownCfg, meta);
  if (notOwn.length) {
    const who = [...new Set(notOwn.map((p) => p.author || p.author_name).filter(Boolean))].slice(0, 4).join(', ');
    cb?.(`  [APIdirect/${tag}] ${org}: ${notOwn.length} post(s) written by other accounts left out${who ? ` (${who})` : ''}`, 'warn');
  }
  return { own, notOwn };
}

// A term is in a post's text if it matches there, or — for a multi-word term — as an actual
// hashtag (#AirPollution, #CleanAir). A hashtag is NOT "the letters appear somewhere once the
// spaces are removed": that matched "cleanair" inside a link (energyandcleanair.org).
function termInText(text, k) {
  if (FW.termMatches(text, k)) return true;
  if (/[\s-]/.test(k)) {
    const tag = '#' + k.replace(/[^a-z0-9]+/g, '');
    const i = text.indexOf(tag);
    if (i !== -1 && !/[a-z0-9]/.test(text.charAt(i + tag.length) || '')) return true;
  }
  return false;
}

// The post's own text (NFKC folds the bold letters LinkedIn posts often use). Only that text:
// a result's title or snippet can carry the author's name ("Centre for Research on Energy and
// Clean Air on X: ..."), which would make every post of that account match "clean air".
const ANY_SUBJECT = '(any subject)';
function keywordsInText(raw, terms) {
  // All scopes: every post counts, whatever it is about, and its "keywords found" says so.
  if ((FW.getActiveFramework() || {}).countEveryPost) return [ANY_SUBJECT];
  const original = String(raw || '').normalize('NFKC');
  const text = original.toLowerCase();
  const found = terms.filter(k => termInText(text, k) && !onlyInNameLists(original, text, k));
  // A post that matches only general terms (the framework's weakTerms, e.g. "emission") is not about the subject.
  const weak = new Set(((FW.getActiveFramework() || {}).weakTerms || []).map(t => String(t).toLowerCase()));
  return found.some(k => !weak.has(String(k).toLowerCase())) ? found : [];
}

// A keyword that appears only inside a list of names — "...WRI India WRI Air Quality Ola Electric Ather Energy
// TERI - The Energy and Resources Institute OMI Foundation..." (an attendee or partner list) — is the name of an
// organisation, not the post being about the subject. On 26 Oct five RaahGiri posts counted as air quality for that
// reason alone. A window of words around the occurrence in which almost every word is capitalised is a list of names;
// hashtags and ordinary sentences are not.
function isNameList(original, pos, len) {
  const win = original.slice(Math.max(0, pos - 90), pos + len + 90);
  // The small words inside names ("Commission for Air Quality Management", "Association of Road Safety") neither make a list
  // nor break one: 30 Oct, nine RaahGiri conference posts counted as air quality because "for" and "of" pulled a partner
  // list under the threshold.
  const LINK = /^(for|of|and|the|on|in|to|at|by|with|&|-|–|—|\|)$/i;
  const words = win.split(/\s+/).filter(w => /[A-Za-z]/.test(w) && !LINK.test(w));
  if (words.length < 8) return false;
  const caps = words.filter(w => /^[A-Z]/.test(w)).length;
  return caps / words.length >= 0.8;
}
function onlyInNameLists(original, lower, term) {
  const k = String(term).toLowerCase();
  if (!k || k.startsWith('re:')) return false;
  let from = 0, found = 0, listed = 0;
  for (;;) {
    const i = lower.indexOf(k, from);
    if (i === -1) break;
    found++;
    if (isNameList(original, i, k.length)) listed++;
    from = i + k.length;
  }
  return found > 0 && listed === found; // no literal occurrence (a hashtag form, a pattern) is never judged here
}

function tweetText(t) { return String(t.text || t.snippet || t.title || ''); }
function isRetweet(t) { return /^RT @/.test(tweetText(t).trim()) || !!t.retweeted_status || !!t.is_retweet; }

// In the report window, not a retweet, and the tweet's own text carries a keyword.
function gateTweets(list, aqKw, dateRange) {
  const kept = [];
  let dropped = 0, retweets = 0;
  for (const t of list.filter(x => inDateRange(x.date || x.created_at, dateRange?.from, dateRange?.to))) {
    if (isRetweet(t)) { retweets++; continue; }
    const kws = keywordsInText(tweetText(t), aqKw);
    if (!kws.length) { dropped++; continue; }
    kept.push({ ...t, keywords_found: kws });
  }
  return { kept, dropped, retweets };
}

// What is saved so the counting rules can be applied again later without fetching.
function slimTweet(t) {
  return {
    id: String(t.id_str || t.id || t.tweet_id || t.rest_id || ''), url: t.url || '', text: tweetText(t).slice(0, 1500),
    date: t.date || t.created_at || '', likes: t.likes || 0, replies: t.replies || 0, retweets: t.retweets || 0, views: t.views || 0,
    author: t.author || '', is_retweet: isRetweet(t),
  };
}

// ── X timeline cross-check ────────────────────────────────────────────────
// The keyword search is not exhaustive: an account's tweets can be missing from the
// provider's search index, and an empty search was being reported as "0 posts"
// (CSTEP showed 0 in every report although it had tweeted about air quality).
// The account's own timeline does not depend on that index, so it is fetched too,
// filtered locally with the same keyword rule, and merged with the search results.
//   X_TIMELINE_MODE = zero (default: only when the search found nothing) | always | off
//   X_TIMELINE_PAGES = page limit per account (default 4, ~20 tweets a page)
// 'always' reads every account's timeline (up to X_TIMELINE_PAGES calls each) and
// roughly doubles the X cost of a run; use it for an audit run, not every run.
function timelineMode() {
  const m = String(process.env.X_TIMELINE_MODE || 'zero').toLowerCase();
  return m === 'off' || m === 'always' ? m : 'zero';
}
const TIMELINE_MAX_PAGES = Math.max(1, parseInt(process.env.X_TIMELINE_PAGES || '4', 10) || 4);

function newestInBatch(batch, ...fields) {
  let newest = null;
  for (const p of batch) {
    for (const f of fields) {
      const d = parseDate(p[f]);
      if (d && (!newest || d > newest)) newest = d;
    }
  }
  return newest;
}

// Newest first. A pinned tweet can sit at the top of page 1 with an old date, so
// paging stops only on a page whose NEWEST tweet is already before the window.
async function fetchTimelineTweets(handle, dateRange, apiKey) {
  const out = [];
  const seen = new Set();
  let pages = 0;
  let exhausted = false;
  for (let page = 1; page <= TIMELINE_MAX_PAGES; page++) {
    const r = await apiFetch('twitter/user/tweets', { username: handle, page }, apiKey);
    const batch = r.tweets || r.posts || [];
    if (!batch.length) { exhausted = true; break; }
    pages++;
    let fresh = 0;
    for (const t of batch) {
      const k = tweetKey(t);
      if (seen.has(k)) continue;
      seen.add(k); out.push(t); fresh++;
    }
    if (fresh === 0) { exhausted = true; break; } // a repeated page
    const newest = newestInBatch(batch, 'date', 'created_at');
    if (dateRange?.from && newest && newest < dateRange.from) { exhausted = true; break; }
  }
  return { tweets: out, pages, capHit: !exhausted };
}

// ── Twitter / X ───────────────────────────────────────────────────────────────
// Smart pagination: fetch pages sequentially, stop as soon as the oldest tweet
// on a page predates dateFrom. Max 5 pages (~100 tweets).
async function fetchTwitter(org, twitterHandle, apiKey, dateRange, aqKw, cb) {
  const EMPTY = { postCount: 0, totalLikes: 0, totalReplies: 0, totalRetweets: 0, totalViews: 0, followers: 0, er: 0, topPosts: [] };
  if (!twitterHandle) {
    cb?.(`  [APIdirect/X] ${org}: no official handle — skipped`, 'warn');
    return { ...EMPTY, noHandle: true };
  }
  const MAX_PAGES = 5;
  try {
    const handle = twitterHandle.replace(/^@/, '');

    // Build a single search query: from:@handle + OR-chain of AQ keywords.
    // Multi-word keywords are quoted; single words are bare.
    // This costs 1–MAX_PAGES calls per org (pagination only), not 21 calls per keyword.
    const kwClause = aqKw
      .map(kw => kw.includes(' ') ? `"${kw}"` : kw)
      .join(' OR ');
    const query = `from:@${handle} (${kwClause}) -is:retweet`;

    // Fetch user followers in parallel with first search page
    const [userRes, firstPageRes] = await Promise.allSettled([
      apiFetch('twitter/user', { username: handle }, apiKey),
      apiFetch('twitter/posts', { query, page: 1 }, apiKey),
    ]);
    const followers = userRes.status === 'fulfilled' ? (userRes.value?.user?.followers_count || 0) : 0;

    // A failed search is not "0 tweets". With the timeline cross-check the report can
    // still be built from the timeline; with neither it is a failed fetch.
    const searchFailed = firstPageRes.status === 'rejected';
    const tlMode = timelineMode();
    if (searchFailed && tlMode === 'off') throw firstPageRes.reason;

    // De-duplicate as pages arrive. The search has been seen to return the same
    // page again for a later page number (one account's 20 tweets came back five
    // times and were reported as 100), so a page that adds nothing new ends the
    // paging, and no tweet is ever counted twice.
    const seenIds = new Set();
    const unique = [];
    let duplicatesRemoved = 0;
    const addBatch = (batch) => {
      let fresh = 0;
      for (const t of batch) {
        const k = tweetKey(t);
        if (seenIds.has(k)) { duplicatesRemoved++; continue; }
        seenIds.add(k); unique.push(t); fresh++;
      }
      return fresh;
    };
    let pagesFetched = 1;
    let exhausted = false; // true when paging ended because there was nothing more in the window
    const firstBatch = searchFailed ? [] : (firstPageRes.value?.tweets || firstPageRes.value?.posts || []);
    addBatch(firstBatch);
    if (!firstBatch.length) exhausted = true;

    // Paginate until we run out of results or cross dateFrom
    if (unique.length > 0) {
      const oldest = oldestInBatch(unique, 'date', 'created_at');
      if (dateRange?.from && oldest && oldest < dateRange.from) {
        exhausted = true;
      } else {
        for (let page = 2; page <= MAX_PAGES; page++) {
          const r = await apiFetch('twitter/posts', { query, page }, apiKey);
          const batch = r.tweets || r.posts || [];
          if (!batch.length) { exhausted = true; break; }
          pagesFetched++;
          const fresh = addBatch(batch);
          if (fresh === 0) { exhausted = true; break; }
          const batchOldest = oldestInBatch(batch, 'date', 'created_at');
          if (dateRange?.from && batchOldest && batchOldest < dateRange.from) { exhausted = true; break; }
        }
      }
    }
    // Stopped by the page limit while still inside the window: more may exist.
    const searchCapHit = !exhausted && pagesFetched >= MAX_PAGES;
    if (duplicatesRemoved > 0) cb?.(`  [APIdirect/X] ${org}: ${duplicatesRemoved} repeated tweet(s) from the API removed`, 'warn');

    // Cross-check with the account's own timeline (see fetchTimelineTweets).
    let timelineRan = false, timelineFailed = false, timelinePages = 0, timelineCapHit = false;
    const fromTimeline = new Set();
    const runTimeline = tlMode === 'always' || (tlMode === 'zero' && gateTweets(unique, aqKw, dateRange).kept.length === 0);
    if (runTimeline) {
      try {
        const tl = await fetchTimelineTweets(handle, dateRange, apiKey);
        timelineRan = true; timelinePages = tl.pages; timelineCapHit = tl.capHit;
        for (const t of tl.tweets) {
          if (isRetweet(t)) continue;
          const k = tweetKey(t);
          if (seenIds.has(k)) continue;
          seenIds.add(k); unique.push(t); fromTimeline.add(k);
        }
      } catch (e) {
        timelineFailed = true;
        cb?.(`  [APIdirect/X] ${org}: timeline cross-check failed — ${e.message}`, 'warn');
      }
    }
    if (searchFailed && !timelineRan) throw firstPageRes.reason;
    if (searchFailed) cb?.(`  [APIdirect/X] ${org}: the search failed; counted from the account's timeline only`, 'warn');

    return buildTwitterResult({
      org, handle, followers, unique, fromTimeline, aqKw, dateRange, cb,
      meta: { duplicatesRemoved, pagesFetched, searchFailed, searchCapHit, timelineRan, timelineFailed, timelinePages, timelineCapHit },
    });
  } catch (e) {
    cb?.(`  [APIdirect/X] ${org}: ${e.message}`, 'warn');
    return failResult(EMPTY, e);
  }
}

// Everything after the fetching: count rules, engagement, top posts. Pure given its inputs,
// so the same function re-counts saved posts (reprocessTwitter) without any API call.
function buildTwitterResult({ org, handle, followers, unique, fromTimeline, meta, aqKw, dateRange, cb }) {
  unique = unique.filter(notExcluded);
  const xSplit = gateOwn('x', 'X', org, unique, { handle }, cb);
  unique = xSplit.own;
  const { kept: tagged, dropped: droppedNoKeyword, retweets: droppedRetweets } = gateTweets(unique, aqKw, dateRange);
  const timelineAdded = tagged.filter(t => fromTimeline.has(tweetKey(t))).length;
  // The count is complete only if whichever source covered the window was not cut short.
  const capHit = (meta.timelineRan && meta.timelinePages > 0) ? meta.timelineCapHit : meta.searchCapHit;
  if (capHit) cb?.(`  [APIdirect/X] ${org}: stopped at the page limit — the count may be lower than the true number`, 'warn');
  if (timelineAdded > 0) cb?.(`  [APIdirect/X] ${org}: the timeline found ${timelineAdded} tweet(s) the search had missed`, 'warn');
  if (droppedNoKeyword > 0) cb?.(`  [APIdirect/X] ${org}: ${droppedNoKeyword} tweet(s) dropped — their text has none of the keywords`, 'warn');
  if (droppedRetweets > 0) cb?.(`  [APIdirect/X] ${org}: ${droppedRetweets} retweet(s) of other accounts left out`, 'warn');

  const totalLikes    = tagged.reduce((s, t) => s + (t.likes    || 0), 0);
  const totalReplies  = tagged.reduce((s, t) => s + (t.replies  || 0), 0);
  const totalRetweets = tagged.reduce((s, t) => s + (t.retweets || 0), 0);
  const totalViews    = tagged.reduce((s, t) => s + (t.views    || 0), 0);
  const totalEngage   = totalLikes + totalReplies + totalRetweets;

  const topPosts = [...tagged]
    .sort((a, b) => ((b.likes || 0) + (b.replies || 0) + (b.retweets || 0)) - ((a.likes || 0) + (a.replies || 0) + (a.retweets || 0)))
    .slice(0, process.env.KEEP_ALL_POSTS ? 1e9 : 5)
    .map(t => ({
      url:            t.url || '',
      snippet:        tweetText(t).slice(0, 250),
      author:         t.author || handle,
      likes:          t.likes    || 0,
      replies:        t.replies  || 0,
      retweets:       t.retweets || 0,
      views:          t.views    || 0,
      date:           t.date || t.created_at || '',
      keywords_found: t.keywords_found,
    }));

  const erVal = er(totalEngage, followers, tagged.length);
  cb?.(`  [APIdirect/X] ${org}: ${tagged.length} AQ tweets (${meta.timelineRan ? 'search + timeline' : 'search'}), ${followers.toLocaleString()} followers, ER=${erVal}%`, tagged.length > 0 ? 'ok' : 'warn');
  const rawTweets = unique.filter(t => inDateRange(t.date || t.created_at, dateRange?.from, dateRange?.to)).map(slimTweet);
  const rawIds = new Set(rawTweets.map(t => t.id).filter(Boolean));
  return {
    postCount: tagged.length, totalLikes, totalReplies, totalRetweets, totalViews, followers, er: erVal, topPosts,
    fetched: unique.length, inRangeCount: tagged.length,
    duplicatesRemoved: meta.duplicatesRemoved, droppedNoKeyword, droppedRetweets, pagesFetched: meta.pagesFetched, capHit,
    searchFailed: meta.searchFailed, timelineRan: meta.timelineRan, timelineFailed: meta.timelineFailed, timelinePages: meta.timelinePages, timelineAdded,
    rawTweets, droppedNotOwn: xSplit.notOwn.length, rawNotOwn: xSplit.notOwn.map(slimTweet),
    rawMeta: { ...meta, handle, followers, fetched: unique.length, timelineIds: [...fromTimeline].filter(k => rawIds.has(k)) },
  };
}

/** Count a saved X result again under the current rules, from its saved tweets. No API call. */
function reprocessTwitter(org, d, aqKw, dateRange, cb) {
  if (!d || !Array.isArray(d.rawTweets) || !d.rawMeta) return d;
  return buildTwitterResult({
    org, handle: d.rawMeta.handle || '', followers: d.rawMeta.followers ?? d.followers ?? 0,
    unique: [...d.rawTweets, ...(d.rawNotOwn || [])], fromTimeline: new Set(d.rawMeta.timelineIds || []), meta: d.rawMeta, aqKw, dateRange, cb,
  });
}

// ── Instagram ─────────────────────────────────────────────────────────────────
// Uses instagram/user/posts — the account's own feed by username, not a
// keyword search (same move as fetchLinkedIn(): fetch the account's own
// content directly instead of guessing authorship from search results, no
// author-substring matching needed since every post already belongs to this
// account). This endpoint has no incremental page cursor — `pages` (1-10)
// fetches that many pages (12 posts each, up to 120) in ONE call from the
// start, so there's no cheaper way to "paginate until old enough" than
// requesting the max in a single shot and checking how far back it reaches.
//
// The catch: requesting all 10 pages (120 posts) at once is the single slowest
// APIdirect call in the pipeline — it's the one that times out. So we ask for
// IG_FIRST_PAGES first (enough posts to cover a normal quarter of activity for
// nearly every org) under a longer-than-default ceiling, and only escalate to
// the 10-page max when that smaller pull hit its cap AND still hadn't reached
// the start of the report window.
const IG_FIRST_PAGES   = parseInt(process.env.IG_FIRST_PAGES  || '2', 10);   // 24 posts; escalates to IG_MAX_PAGES while still inside the window
const IG_MAX_PAGES     = 10;                                                  // API ceiling — 120 posts
const IG_POSTS_TIMEOUT = parseInt(process.env.IG_POSTS_TIMEOUT || '75000', 10);

async function fetchInstagramPosts(org, handle, apiKey, dateRange, cb) {
  let pages = Math.min(Math.max(IG_FIRST_PAGES, 1), IG_MAX_PAGES);
  let data  = await apiFetch('instagram/user/posts', { username: handle, pages }, apiKey, { timeout: IG_POSTS_TIMEOUT });
  let posts = data?.posts || [];
  let hitCeiling = posts.length >= pages * 12;
  let oldest = oldestInBatch(posts, 'date');

  const needMore = hitCeiling && pages < IG_MAX_PAGES && !!dateRange?.from && (!oldest || oldest >= dateRange.from);
  if (needMore) {
    cb?.(`  [APIdirect/IG] ${org}: ${pages * 12} posts still inside the window — escalating to ${IG_MAX_PAGES} pages`, 'warn');
    pages = IG_MAX_PAGES;
    data  = await apiFetch('instagram/user/posts', { username: handle, pages }, apiKey, { timeout: IG_POSTS_TIMEOUT });
    posts = data?.posts || [];
    hitCeiling = posts.length >= pages * 12;
  }
  return { posts, reqPages: pages, hitCeiling };
}

async function fetchInstagram(org, igHandle, apiKey, dateRange, aqKw, cb) {
  const EMPTY = { postCount: 0, totalLikes: 0, totalComments: 0, totalViews: 0, followers: 0, er: 0, topPosts: [] };
  if (!igHandle) {
    cb?.(`  [APIdirect/IG] ${org}: no official handle — skipped`, 'warn');
    return { ...EMPTY, noHandle: true };
  }
  const handle = igHandle.replace(/^@/, '').trim();
  try {
    const [postsRes, userRes] = await Promise.allSettled([
      fetchInstagramPosts(org, handle, apiKey, dateRange, cb),
      apiFetch('instagram/user', { username: handle }, apiKey),
    ]);
    const followers = (userRes.status === 'fulfilled' && userRes.value) ? (userRes.value?.user?.follower_count || 0) : 0;

    // If posts call failed but profile succeeded, return partial data (followers known, posts unavailable)
    // rather than hard-failing the entire org — avoids ✗ for accounts where only the posts endpoint errors.
    if (postsRes.status === 'rejected') {
      const e = postsRes.reason;
      cb?.(`  [APIdirect/IG] ${org}: posts fetch failed (${e.message}) — recording 0 posts with ${followers.toLocaleString()} followers`, 'warn');
      return { ...EMPTY, followers, failed: true, failReason: e.code || require('./sentinel').classifyError(e), failMessage: e.message };
    }

    const { posts: allPosts, reqPages, hitCeiling } = postsRes.value;
    const fetched = allPosts.length;
    const oldest = oldestInBatch(allPosts, 'date');
    // Only a coverage gap if we hit the requested-page ceiling AND still
    // hadn't reached back before the report window — if the account has
    // fewer posts than the ceiling, we've genuinely seen its entire history.
    const truncated = hitCeiling && !!dateRange?.from && (!oldest || oldest >= dateRange.from);
    if (truncated) {
      cb?.(`  [APIdirect/IG] ${org}: hit the ${reqPages}-page/${reqPages * 12}-post ceiling while still inside the date window — org posts frequently, older in-range posts may exist beyond this cap`, 'warn');
    }

    return buildInstagramResult({ org, followers, posts: allPosts, meta: { fetched, truncated, reqPages }, aqKw, dateRange, cb, igHandle });
  } catch (e) {
    cb?.(`  [APIdirect/IG] ${org}: ${e.message}`, 'warn');
    return failResult(EMPTY, e);
  }
}

function igText(p) { return String(p.snippet || p.caption || p.text || p.title || ''); }
function igKey(p) { return String(p.id || p.url || `${p.date}:${igText(p).slice(0, 80)}`); }

function slimInstagramPost(p) {
  return {
    id: String(p.id || ''), url: p.url || '', snippet: igText(p).slice(0, 1500), date: p.date || '',
    likes: p.likes || 0, comments: p.comments || 0, views: p.views || 0,
    author: p.author || p.author_name || '', is_video: !!p.is_video,
  };
}

// Window, no repeats, and the post's own caption carries a keyword (same rule as X and LinkedIn:
// own text only, short acronyms stand alone, hashtags as hashtags). Pure given its inputs, so the
// same function re-counts saved posts (reprocessInstagram) without any API call.
function buildInstagramResult({ org, followers, posts: allPosts, meta, aqKw, dateRange, cb, igHandle }) {
  allPosts = allPosts.filter(notExcluded);
  const igSplit = gateOwn('ig', 'IG', org, allPosts, { igHandle }, cb);
  allPosts = igSplit.own;
  const seen = new Set();
  const unique = [];
  let duplicatesRemoved = 0;
  for (const p of allPosts) {
    const k = igKey(p);
    if (seen.has(k)) { duplicatesRemoved++; continue; }
    seen.add(k); unique.push(p);
  }
  const windowPosts = unique.filter(p => inDateRange(p.date, dateRange?.from, dateRange?.to));
  const inRange = windowPosts.length;
  const terms = [...new Set([...AQ_KEYWORDS_SEARCH, ...(aqKw || AQ_KW_BASE)])];
  const posts = [];
  for (const p of windowPosts) {
    const kws = keywordsInText(igText(p), terms);
    if (kws.length) posts.push({ ...p, keywords_found: kws });
  }
  const droppedNoKeyword = inRange - posts.length;
  if (duplicatesRemoved > 0) cb?.(`  [APIdirect/IG] ${org}: ${duplicatesRemoved} repeated post(s) from the API removed`, 'warn');

  const totalLikes    = posts.reduce((s, p) => s + (p.likes    || 0), 0);
  const totalComments = posts.reduce((s, p) => s + (p.comments || 0), 0);
  const totalViews    = posts.reduce((s, p) => s + (p.views    || 0), 0);
  const totalEngage   = totalLikes + totalComments;
  const topPosts = [...posts]
    .sort((a, b) => ((b.likes || 0) + (b.comments || 0)) - ((a.likes || 0) + (a.comments || 0)))
    .slice(0, process.env.KEEP_ALL_POSTS ? 1e9 : 5)
    .map(p => ({
      url:      p.url || '',
      snippet:  igText(p).slice(0, 250),
      author:   p.author || p.author_name || '',
      likes:    p.likes    || 0,
      comments: p.comments || 0,
      views:    p.views    || 0,
      date:     p.date     || '',
      isVideo:  !!p.is_video,
      keywords_found: p.keywords_found,
    }));
  const erVal = er(totalEngage, followers, posts.length);
  cb?.(`  [APIdirect/IG] ${org}: ${meta.fetched} fetched → ${inRange} in range → ${posts.length} AQ posts, ${followers.toLocaleString()} followers, ER=${erVal}%`, posts.length > 0 ? 'ok' : 'warn');
  return {
    postCount: posts.length, totalLikes, totalComments, totalViews, followers, er: erVal, topPosts,
    fetched: meta.fetched, inRangeCount: inRange, truncated: meta.truncated, duplicatesRemoved, droppedNoKeyword,
    rawPosts: windowPosts.map(slimInstagramPost), droppedNotOwn: igSplit.notOwn.length, rawNotOwn: igSplit.notOwn.filter(p => inDateRange(p.date, dateRange?.from, dateRange?.to)).map(slimInstagramPost),
    rawMeta: { followers, fetched: meta.fetched, truncated: meta.truncated, reqPages: meta.reqPages, igHandle: igHandle || '' },
  };
}

/** Count a saved Instagram result again under the current rules, from its saved posts. No API call. */
function reprocessInstagram(org, d, aqKw, dateRange, cb) {
  if (!d || !Array.isArray(d.rawPosts) || !d.rawMeta) return d;
  const m = d.rawMeta;
  return buildInstagramResult({ org, followers: m.followers ?? d.followers ?? 0, posts: [...d.rawPosts, ...(d.rawNotOwn || [])], meta: { fetched: m.fetched ?? d.rawPosts.length, truncated: m.truncated, reqPages: m.reqPages }, aqKw, dateRange, cb, igHandle: m.igHandle });
}

// ── YouTube channel resolution + subscriber count ─────────────────────────────
// Used by this module's own run() (below) to show a subscriber count
// alongside LinkedIn/Twitter/Instagram in the Social Media summary table.
// youtube-er.js's own engagement-rate section resolves the channel itself via
// YouTube Data API v3 instead (channels.list?forHandle=...) — that section
// needs subscriber-hidden detection and video listing that only the official
// API exposes, so it doesn't reuse this APIdirect-based resolution.
async function fetchYouTubeChannel(org, ytHandle, apiKey, cb) {
  try {
    // Accept full YouTube URLs; Channel IDs (UC...) passed as-is; @handles have @ stripped
    const urlM = ytHandle && ytHandle.match(/youtube\.com\/(?:channel\/(UC[A-Za-z0-9_-]{22})|@([A-Za-z0-9_.-]+))/);
    const resolvedHandle = urlM ? (urlM[1] || `@${urlM[2]}`) : (ytHandle || null);
    const isChannelId = resolvedHandle && /^UC[A-Za-z0-9_-]{22}$/.test(resolvedHandle);
    const query = isChannelId ? resolvedHandle : resolvedHandle ? resolvedHandle.replace(/^@/, '') : org;
    const r = await apiFetch('youtube/channels', { query }, apiKey);
    let ch = (r.channels || [])[0];
    // When no handle/id is configured we search by org name — verify title matches.
    if (!resolvedHandle && ch) {
      const titleLower = (ch.title || '').toLowerCase();
      const orgWords = org.toLowerCase().split(/\s+/).filter(w => w.length > 3);
      const matched = orgWords.filter(w => titleLower.includes(w)).length;
      if (matched === 0) {
        cb?.(`  [APIdirect/YT] ${org}: channel "${ch.title}" doesn't match org name — subscriber count skipped`, 'warn');
        ch = null;
      }
    }
    if (!ch) return { subscribers: 0, channelTitle: '', channelUrl: '', channelId: null };
    const subscribers = parseInt((ch.subscriber_count || '0').replace(/[^\d]/g, ''), 10) || 0;
    cb?.(`  [APIdirect/YT] ${org}: ${subscribers.toLocaleString()} subscribers`, 'ok');
    return { subscribers, channelTitle: ch.title || '', channelUrl: ch.url || '', channelId: ch.channel_id || null };
  } catch (e) {
    cb?.(`  [APIdirect/YT] ${org} channel: ${e.message}`, 'warn');
    return { subscribers: 0, channelTitle: '', channelUrl: '', channelId: null };
  }
}


// ── Main export ───────────────────────────────────────────────────────────────

/**
 * @param {object} cfg  - must include APIDIRECT_KEY
 * @param {string[]} selectedOrgs
 * @param {object} orgHandles  - { "OrgName": { twitter?: "@handle", instagram?: "@handle", youtube?: "@handle" } }
 * @param {Function} cb
 * @returns {Promise<Array>} one entry per org
 */
async function run(cfg, selectedOrgs, orgHandles = {}, cb) {
  const apiKey = cfg.APIDIRECT_KEY;
  setLogger(cb);   // route adaptive-throttle notices into the run transcript
  resetGates();    // fresh concurrency headroom for this run
  usageByEndpoint.clear();
  if (!apiKey) {
    cb?.('  [APIdirect] No APIDIRECT_KEY — social collection skipped', 'warn');
    return selectedOrgs.map(org => ({
      org,
      li: { postCount: 0, totalLikes: 0, totalComments: 0, totalShares: 0, totalViews: 0, followers: 0, er: 0, topPosts: [] },
      tw: { postCount: 0, totalLikes: 0, totalReplies: 0, totalRetweets: 0, totalViews: 0, followers: 0, er: 0, topPosts: [] },
      ig: { postCount: 0, totalLikes: 0, totalComments: 0, totalViews: 0, followers: 0, er: 0, topPosts: [] },
      yt: { subscribers: 0, channelTitle: '', channelUrl: '' },
    }));
  }

  const dateRange = { from: parseDate(cfg.DATE_FROM), to: parseDate(cfg.DATE_TO) };
  cb?.(`  APIdirect date window: ${dateRange.from ? dateRange.from.toISOString().slice(0,10) : '—'} → ${dateRange.to ? dateRange.to.toISOString().slice(0,10) : '—'} (smart pagination — stops when oldest post predates window start)`);
  cb?.(`  APIdirect social collection: ${selectedOrgs.length} orgs (LI + X + IG + YT channel)…`);

  // Merge base AQ keywords with user-supplied scope keywords so all filters
  // and API queries cover the full configured topic scope.
  const aqKw = buildAqKeywords(cfg.SCOPE_KEYWORDS);
  const scopeExtra = aqKw.length - AQ_KW_BASE.length;
  cb?.(`  APIdirect AQ keywords: ${aqKw.length} terms (${AQ_KW_BASE.length} base + ${scopeExtra} from scope)`);

  // Process 3 orgs at a time to stay within rate limits
  const results = [];
  for (let i = 0; i < selectedOrgs.length; i += 3) {
    const batch = selectedOrgs.slice(i, i + 3);
    const batchResults = await Promise.allSettled(batch.map(async org => {
      const handles = orgHandles[org] || {};
      const [li, tw, ig, yt] = await Promise.allSettled([
        fetchLinkedIn(org, handles.linkedin || null, apiKey, dateRange, aqKw, cb),
        fetchTwitter(org, handles.twitter || null, apiKey, dateRange, aqKw, cb),
        fetchInstagram(org, handles.instagram || null, apiKey, dateRange, aqKw, cb),
        fetchYouTubeChannel(org, handles.youtube || null, apiKey, cb),
      ]);
      // Rejected platform promises are failures, not zeros — keep the flag.
      const rejected = (res, EMPTY) =>
        res.status === 'fulfilled' ? res.value : failResult(EMPTY, res.reason || new Error('unknown'));
      return {
        org,
        li: rejected(li, { postCount: 0, totalLikes: 0, totalComments: 0, totalShares: 0, totalViews: 0, followers: 0, er: 0, topPosts: [] }),
        tw: rejected(tw, { postCount: 0, totalLikes: 0, totalReplies: 0, totalRetweets: 0, totalViews: 0, followers: 0, er: 0, topPosts: [] }),
        ig: rejected(ig, { postCount: 0, totalLikes: 0, totalComments: 0, totalViews: 0, followers: 0, er: 0, topPosts: [] }),
        yt: yt.status === 'fulfilled' ? yt.value : { subscribers: 0, channelTitle: '', channelUrl: '' },
      };
    }));
    for (const r of batchResults) {
      if (r.status === 'fulfilled') results.push(r.value);
    }
  }

  const total = [...usageByEndpoint.values()].reduce((a, b) => a + b, 0);
  const detail = [...usageByEndpoint.entries()].sort((a, b) => b[1] - a[1]).map(([e, n]) => `${e} ${n}`).join(' · ');
  cb?.(`  [APIdirect] usage this run: ${total} calls (~$${(total * 0.006).toFixed(2)} at $0.006/call, $${(total * 0.01).toFixed(2)} at the $0.01 the report cost uses) — ${detail}`, 'ok');

  return results;
}

module.exports = {
  run,
  // Individual fetchers + helpers exported for the sentinel's targeted retries
  fetchLinkedIn, fetchTwitter, fetchInstagram, fetchYouTubeChannel,
  reprocessTwitter, reprocessLinkedIn, reprocessInstagram, setExcludedPosts, setOwnAccountConfig,
  buildAqKeywords, parseDate, inDateRange, isAQ,
  AQ_KEYWORDS_SEARCH,
};
