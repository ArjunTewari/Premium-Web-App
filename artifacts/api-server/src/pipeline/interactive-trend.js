"use strict";
/**
 * The "All scopes" points of the Trends tab, made from the Interactive datasets (every post of a week, any subject).
 *
 * A weekly report's trend file holds, per organisation, the SoV score and the real counts behind it. For All scopes the same
 * shape is made from the dataset of a week:
 *   - posts per platform (li, x, ig, yt): every post of the week, whatever its scope
 *   - tv / print: the REAL press and TV articles of the week. Placeholder (sample) articles are never counted. Until articles
 *     on every subject are collected, the real ones are the air-quality articles the weekly collection holds.
 *   - mentions / aeo: 0. The AI-assistant measurement is not used in the all-scope views (it stays with the weekly reports).
 *   - SoV score: the average of an organisation's news share and social share (each a % of all organisations' articles / posts).
 */

const r1 = (n) => Math.round(n * 10) / 10;

/** @returns { dateFrom, dateTo, generatedAt, orgs, scores, file } */
function trendSummaryOfDataset(ds, file) {
  const orgs = (ds.orgs || []).slice();
  const posts = ds.posts || [];
  const arts = (ds.articles || []).filter((a) => !a.z);
  const per = Object.fromEntries(orgs.map((o) => [o, { li: 0, x: 0, ig: 0, yt: 0, tv: 0, print: 0 }]));
  for (const p of posts) if (per[p.o] && p.p in per[p.o]) per[p.o][p.p]++;
  for (const a of arts) if (per[a.o]) per[a.o][a.k === "tv" ? "tv" : "print"]++;
  const totalArts = orgs.reduce((n, o) => n + per[o].tv + per[o].print, 0);
  const totalPosts = orgs.reduce((n, o) => n + per[o].li + per[o].x + per[o].ig + per[o].yt, 0);
  const scores = {};
  for (const o of orgs) {
    const c = per[o];
    const articles = c.tv + c.print, social = c.li + c.x + c.ig + c.yt;
    const pressShare = totalArts ? (articles / totalArts) * 100 : 0;
    const socialShare = totalPosts ? (social / totalPosts) * 100 : 0;
    scores[o] = {
      sovScore: r1((pressShare + socialShare) / 2), pressShare: r1(pressShare), llmShare: 0, socialShare: r1(socialShare),
      articles, aeo: 0, social: 0, tv: c.tv, print: c.print, mentions: 0, li: c.li, x: c.x, ig: c.ig, yt: c.yt,
    };
  }
  return { dateFrom: ds.dateFrom, dateTo: ds.dateTo, generatedAt: ds.generatedAt || "", orgs, scores, file };
}

module.exports = { trendSummaryOfDataset };
