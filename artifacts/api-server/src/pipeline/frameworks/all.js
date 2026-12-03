"use strict";
// All scopes — every post and article of the period on ANY subject, sorted into Air quality, Climate, Sustainability or Other.
//
// This is not a subject like the other three: nothing is filtered by keyword. The run (pipeline/all-scopes.js) collects each
// organisation's own posts and every article that names it, labels each with its scope, and the report is built from them with
// the same layout as the other reports. What differs from a subject framework:
//   - the "topics" of the Topic Ownership Map are the four scopes;
//   - countEveryPost: a post is counted whatever it is about (the subject keyword rule is not applied), and a post's "keywords found"
//     says so instead of listing words;
//   - noAeo / noSummary: no AI-assistant (AEO) measurement, no Executive Summary and no Action Matrix, so the share of voice is the
//     average of the press share and the social share.
// The word lists below are only the unions of the three subjects' (they are used for the "scope keywords" shown to the client).

const aq = require("./air-quality"), cl = require("./climate"), su = require("./sustainability");
const union = (k) => {
  const seen = new Set(), out = [];
  for (const x of [aq, cl, su].flatMap((f) => f[k] || []).map(String)) if (!seen.has(x.toLowerCase())) { seen.add(x.toLowerCase()); out.push(x); }
  return out;
};
// the lists the three subjects keep per word-match mode: matched as whole words here, so the air-quality list is used as is
const wordSafe = (list) => list.filter((t) => t.length > 3 || /\s/.test(t));

module.exports = {
  id: "all",
  name: "All scopes",
  short: "All",
  title: "All scopes",
  eyebrow: "All-scope Media Intelligence · India",
  platform: "Media Intelligence",
  subject: "any subject",
  sector: "environment and sustainability sector",
  relevanceRule: "any subject: air quality, climate, sustainability or anything else the organisation is named in",
  evidencePhrase: "a subject",
  specificity: "subject",
  catchAll: "other",
  matchMode: "word",
  countEveryPost: true,
  noAeo: true,
  noSummary: true,
  // no word substitution: it would also rewrite the posts and articles shown (an article about air quality keeps its words);
  // the page's own wording is set by all-scopes-html.js
  terms: null,

  topics: [
    { key: "air-quality", label: "Air quality", subtitle: "Air pollution, smog, PM2.5, clean-air policy and its health effects" },
    { key: "climate", label: "Climate", subtitle: "Climate change, heat, extreme weather, adaptation, mitigation, climate finance" },
    { key: "sustainability", label: "Sustainability", subtitle: "SDGs, ESG, circular economy, water, biodiversity, energy transition" },
    { key: "other", label: "Other", subtitle: "Events, hiring, awards, organisation news and anything outside the three subjects" },
  ],

  gateKeywords: wordSafe(union("gateKeywords")),
  socialSearchKeywords: wordSafe(union("socialSearchKeywords")),
  postFilterTerms: wordSafe(union("postFilterTerms")),
  youtubeTerms: wordSafe(union("youtubeTerms")),
  xKeywords: union("xKeywords"),
  exaClusters: union("exaClusters"),
  aeoQuestions: union("aeoQuestions"),
  aeoQuestionsReport: union("aeoQuestionsReport"),
  aeoQuestionsDiscovery: union("aeoQuestionsDiscovery"),
  defaultScope: union("defaultScope"),
  weakTerms: [],
};
