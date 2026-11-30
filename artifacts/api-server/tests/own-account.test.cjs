// Run: node tests/own-account.test.cjs (needs the app's node_modules). No network, no Claude.
// Only the organisation's own posts count: a feed also shows posts other accounts wrote (Instagram collabs, LinkedIn staff
// posts and reposts). 23-29 Nov: 9 Instagram posts by figuringout.co on CSE's feed, LinkedIn posts by Raj Shamani, and
// Priyadarshi Singh (a person) on CSTEP's and WRI India's.
const path = require("path");
const dir = path.join(__dirname, "..", "src", "pipeline");
const O = require(path.join(dir, "own-account.js")), C = require(path.join(dir, "apidirect-collector.js")), FW = require(path.join(dir, "frameworks"));
let fail = 0; const eq = (n, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) fail++; console.log(ok ? "PASS" : "FAIL", n, ok ? "" : `\n  got ${JSON.stringify(g)}\n  want ${JSON.stringify(w)}`); };

const CSE = "Centre for Science and Environment";
const li = (poster, author, id = 1) => ({ url: `https://www.linkedin.com/posts/${poster}_air-quality-activity-${id}-AbCd?utm_source=x`, author, text: "air quality", date: "2026-11-25T09:00:00Z", likes: 3, comments: 0, shares: 0 });
const own = (p, post, org, meta) => O.isOwn(p, post, org, {}, meta);

// LinkedIn
eq("the organisation's page is its own", own("li", li("centre-for-science-and-environment-new-delhi", "Centre for Science and Environment, New Delhi"), CSE), true);
eq("a person's post on the feed is not", own("li", li("rajshamani", "Raj Shamani"), CSE), false);
eq("a person with a similar vanity is not", own("li", li("priyadarshi-singh-1a2b", "Priyadarshi Singh"), "CSTEP"), false);
eq("a short name must be a whole word (TERI is not 'materials')", own("li", li("materials-inc", "Materials Inc"), "TERI"), false);
eq("TERI's page is its own", own("li", li("teri-india", "TERI - The Energy and Resources Institute"), "TERI"), true);
eq("the name as an acronym: SRIHER", own("li", { url: "", author: "Sri Ramachandra Institute Of Higher Education and Research" }, "SRIHER"), true);
eq("a regional account of the same name stays (ICCT LATAM)", own("li", li("icct-latam", "ICCT LATAM"), "ICCT"), true);
eq("another organisation is not", own("li", li("nrdc-india", "NRDC India"), "TERI"), false);
eq("no author and no poster: cannot tell, kept", own("li", { url: "", text: "x" }, CSE), true);
eq("the page slug from the settings is used", O.isOwn("li", li("cstep", "Center for Study of Science, Technology and Policy (CSTEP)"), "CSTEP", { ORG_LI_HANDLES: { CSTEP: "https://www.linkedin.com/company/cstep/" } }), true);

// Instagram and X
eq("Instagram: the account's handle is its own", own("ig", { author: "cseindia" }, CSE, { igHandle: "cseindia" }), true);
eq("Instagram: a collab post by another account is not", own("ig", { author: "figuringout.co" }, CSE, { igHandle: "cseindia" }), false);
eq("Instagram: the handle can be given as an address or with @", [own("ig", { author: "wri_india" }, "WRI India", { igHandle: "@wri_india" }), own("ig", { author: "wri_india" }, "WRI India", { igHandle: "https://www.instagram.com/wri_india/" })], [true, true]);
eq("Instagram: no handle known, cannot tell, kept", own("ig", { author: "someone" }, "Nobody Org", {}), true);
eq("Instagram: no author, kept", own("ig", { author: "" }, CSE, { igHandle: "cseindia" }), true);
eq("X: case does not matter", own("x", { author: "CSEINDIA" }, CSE, { handle: "cseindia" }), true);
eq("X: another account is not", own("x", { author: "CAQM_Official" }, CSE, { handle: "cseindia" }), false);
eq("the saved list of handles supplies the Instagram account when the data does not", own("ig", { author: "figuringout.co" }, CSE), false);

// the counting: third-party posts are set aside, and a re-count can look at them again
FW.setActiveFramework("air-quality");
const range = { from: new Date("2026-11-23T00:00:00Z"), to: new Date("2026-11-29T23:59:59Z") };
const kw = C.buildAqKeywords([]);
const ig = (id, author) => ({ url: `https://www.instagram.com/p/${id}/`, author, snippet: "Delhi air pollution and AQI this week", date: "2026-11-25T09:00:00Z", likes: 10, comments: 2, views: 0 });
C.setOwnAccountConfig({});
const saved = { rawPosts: [ig("a", "cseindia"), ig("b", "figuringout.co"), ig("c", "figuringout.co")], rawMeta: { followers: 1000, fetched: 3, igHandle: "cseindia" } };
const r = C.reprocessInstagram(CSE, saved, kw, range, () => {});
eq("Instagram: only the account's own post is counted", [r.postCount, r.droppedNotOwn, r.rawPosts.length, r.rawNotOwn.length], [1, 2, 1, 2]);
const again = C.reprocessInstagram(CSE, JSON.parse(JSON.stringify(r)), kw, range, () => {});
eq("a second re-count gives the same result", [again.postCount, again.droppedNotOwn], [1, 2]);
const widened = C.reprocessInstagram(CSE, { ...JSON.parse(JSON.stringify(r)), rawMeta: { ...r.rawMeta, igHandle: "figuringout.co" } }, kw, range, () => {});
eq("a different account set later brings the set-aside posts back into the count", widened.postCount, 2);

const lr = C.reprocessLinkedIn(CSE, { rawPosts: [li("centre-for-science-and-environment-new-delhi", "Centre for Science and Environment, New Delhi", 1), li("rajshamani", "Raj Shamani", 2)], rawMeta: { followers: 1000, source: "timeline", timelinePages: 1 } }, kw, () => {});
eq("LinkedIn: a person's post is set aside", [lr.postCount, lr.droppedNotOwn], [1, 1]);

// the Interactive page's own list of posts
const PS = require(path.join(dir, "post-scopes.js"));
const results = [{ org: CSE, igData: { rawPosts: [ig("a", "cseindia"), ig("b", "figuringout.co")], rawMeta: { igHandle: "cseindia" } } }];
eq("the Interactive list holds only own posts", PS.collectPosts(results, "2026-11-23", "2026-11-29").length, 1);

console.log(fail ? `${fail} FAILED` : "all passed"); process.exit(fail ? 1 : 0);
