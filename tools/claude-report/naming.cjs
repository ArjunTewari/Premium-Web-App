// Report names come from the app's own module so the Claude Code tools and the app can never disagree.
// <Subject>-Full-<period>-<n>orgs.html, e.g. AQ-Full-1-week-29Nov2026-Wk47-21orgs.html (the week ending Sun 29 Nov 2026, week 47 of the year, 21 organisations);
// <Subject>-Snap|Bench-<org>-<period>.html. The rules are written at the top of the module.
module.exports = require("../../artifacts/api-server/src/pipeline/report-naming.js");
