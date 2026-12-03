"use strict";
/**
 * Report file names, one scheme for the app and for the Claude Code tools.
 *
 *   Full report:             <Subject>-Full-<Period>-<n>orgs.html     AQ-Full-Wk2-Oct26-21orgs.html
 *   Snapshot / benchmark:    <Subject>-Snap|Bench-<org>-<Period>.html AQ-Snap-cstep-Aug26.html
 *
 *   Subject  AQ | Climt | Sust
 *   Period   weeks in a row (Mon-Sun):      <n>-week-<end date>-Wk<first>[-<last>]
 *                                            1-week-29Nov2026-Wk47        (Mon 23 - Sun 29 Nov 2026)
 *                                            4-week-29Nov2026-Wk44-47     (the 4 weeks ending Sun 29 Nov 2026)
 *                                            Quarterly-29Nov2026-Wk35-47  (13 weeks ending Sun 29 Nov 2026)
 *            whole calendar month(s):        <Mon><yy> | <Mon>-<Mon><yy> Oct26, Aug-Sep26, Nov25-Feb26
 *            any other window:               <d><Mon>-<d><Mon><yy>       14Sep-11Oct26
 *   The end date is the Sunday the period ends on, so the name says how far the data goes ("1-week 29 Nov 2026").
 *   The week number is the week of the YEAR: week 1 starts on the year's first Monday and the weeks run on to week 52
 *   (a week belongs to the year its Monday is in: Mon 23 Nov 2026 is week 47; Mon 28 Dec 2026 is week 52).
 *   A window of 7, 14, 21 ... days that starts on a Monday is written in weeks (13 weeks is "Quarterly"); a window that does
 *   not start on a Monday is not a week and is written out as dates.
 *   A snapshot / benchmark is about one organisation, so the organisation (not "1orgs") is in the name; without it two
 *   snapshots of the same period would overwrite each other.
 */
const SUBJECT_BY_FRAMEWORK = { "air-quality": "AQ", climate: "Climt", sustainability: "Sust", all: "All" };
const SUBJECTS = ["AQ", "Climt", "Sust", "All"];
const KINDS = { full: "Full", snap: "Snap", snapshot: "Snap", bench: "Bench", benchmark: "Bench" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const subjectOfFramework = (id) => SUBJECT_BY_FRAMEWORK[id] || "AQ";

const DAY = 864e5;
// The n-th Monday of its month is week n: a Monday on the 1st-7th is week 1, the 8th-14th week 2, ... the 29th-31st week 5.
// (The scheme before the week of the year; kept to read old names.)
const weekOfMonth = (monday) => Math.ceil(monday.getUTCDate() / 7);

// Week 1 of a year starts on its first Monday (Jan 1-7); a Monday's week number is how many weeks since then, plus one.
const firstMonday = (year) => { const j = new Date(Date.UTC(year, 0, 1)); return new Date(Date.UTC(year, 0, 1 + ((8 - j.getUTCDay()) % 7))); };
const weekOfYear = (monday) => Math.floor((monday - firstMonday(monday.getUTCFullYear())) / (7 * DAY)) + 1;
const endLabel = (d) => `${d.getUTCDate()}${MON[d.getUTCMonth()]}${d.getUTCFullYear()}`;

function period(dateFrom, dateTo) {
  const a = new Date(`${dateFrom}T00:00:00Z`), b = new Date(`${dateTo}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) throw new Error(`bad dates ${dateFrom} / ${dateTo}`);
  const days = Math.round((b - a) / DAY) + 1;
  const lastDay = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0)).getUTCDate();
  const calendar = a.getUTCDate() === 1 && b.getUTCDate() === lastDay;
  if (!calendar && a.getUTCDay() === 1 && days % 7 === 0) {
    const n = days / 7;
    const last = new Date(a.getTime() + (n - 1) * 7 * DAY); // the Monday of the last week
    const w1 = weekOfYear(a), w2 = weekOfYear(last);
    const kind = n === 13 ? "Quarterly" : `${n}-week`;
    const weeks = n === 1 ? `Wk${w1}` : a.getUTCFullYear() === last.getUTCFullYear() ? `Wk${w1}-${w2}` : `Wk${w1}-Wk${w2}`;
    return `${kind}-${endLabel(b)}-${weeks}`;
  }
  return legacyPeriod(dateFrom, dateTo);
}

/** The period part as written before the week of the year (week of the month: Wk2-Oct26). Kept so old names can be read. */
function legacyPeriod(dateFrom, dateTo) {
  const a = new Date(`${dateFrom}T00:00:00Z`), b = new Date(`${dateTo}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) throw new Error(`bad dates ${dateFrom} / ${dateTo}`);
  const days = Math.round((b - a) / DAY) + 1;
  const ay = a.getUTCFullYear(), by = b.getUTCFullYear(), yy = (y) => String(y).slice(2);
  const am = MON[a.getUTCMonth()], bm = MON[b.getUTCMonth()];
  const lastDay = new Date(Date.UTC(by, b.getUTCMonth() + 1, 0)).getUTCDate();
  if (a.getUTCDate() === 1 && b.getUTCDate() === lastDay) {
    if (ay === by && am === bm) return `${am}${yy(ay)}`;
    return ay === by ? `${am}-${bm}${yy(by)}` : `${am}${yy(ay)}-${bm}${yy(by)}`;
  }
  if (a.getUTCDay() === 1 && days % 7 === 0) {
    const n = days / 7;
    const last = new Date(a.getTime() + (n - 1) * 7 * DAY); // the Monday of the last week
    const w1 = weekOfMonth(a), w2 = weekOfMonth(last), lm = MON[last.getUTCMonth()], ly = last.getUTCFullYear();
    if (n === 1) return `Wk${w1}-${am}${yy(ay)}`;
    if (ay === ly && a.getUTCMonth() === last.getUTCMonth()) return `Wk${w1}-${w2}-${am}${yy(ay)}`;
    return ay === ly ? `Wk${w1}${am}-Wk${w2}${lm}${yy(ly)}` : `Wk${w1}${am}${yy(ay)}-Wk${w2}${lm}${yy(ly)}`;
  }
  return ay === by ? `${a.getUTCDate()}${am}-${b.getUTCDate()}${bm}${yy(by)}` : `${a.getUTCDate()}${am}${yy(ay)}-${b.getUTCDate()}${bm}${yy(by)}`;
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function reportName({ subject = "AQ", kind = "Full", dateFrom, dateTo, orgs, org }) {
  const s = SUBJECTS.find((x) => x.toLowerCase() === String(subject).toLowerCase()) || SUBJECT_BY_FRAMEWORK[subject];
  const k = KINDS[String(kind).toLowerCase()];
  if (!s) throw new Error(`subject must be AQ, Climt, Sust or All (got ${subject})`);
  if (s === "All" && String(kind).toLowerCase() !== "full") throw new Error("All scopes has only the full report");
  if (!k) throw new Error(`kind must be Full, Snap or Bench (got ${kind})`);
  const p = period(dateFrom, dateTo);
  // The All scopes report pairs with the Interactive file of the same period (All-Scope-<period>-<n>orgs.json).
  if (k === "Full") return s === "All" ? `All-Scope-${p}-${orgs}orgs.html` : `${s}-Full-${p}-${orgs}orgs.html`;
  if (!org) throw new Error("a snapshot or benchmark needs the organisation");
  return `${s}-${k}-${slug(org)}-${p}.html`;
}

/** The interactive file of a period (what the Interactive tab reads): All-Scope-Wk1-Nov26-21orgs.json. "All Scope" = every post,
 *  sorted into air quality / climate / sustainability / other, so it carries no single subject prefix (AQ / Climt / Sust). */
function interactiveName({ dateFrom, dateTo, orgs }) {
  return `All-Scope-${period(dateFrom, dateTo)}-${orgs}orgs.json`;
}

/** "Snap" / "Bench" files, new or legacy (aq-snapshot-…); null for a full report. */
const DERIVED_NAME = /^(?:(?:aq|climt|sust)-(bench|snap)-|aq-(benchmark|snapshot)-)/i;
function derivedKindOfName(name) {
  const m = DERIVED_NAME.exec(String(name));
  if (!m) return null;
  return /^b/i.test(m[1] || m[2]) ? "benchmark" : "snapshot";
}

/** The subject code a stored name starts with (new or legacy TMP-/aq- names). */
function subjectOfName(name) {
  if (/^All-Scope-/i.test(String(name))) return "All";
  const m = /^(AQ|Climt|Sust)-/i.exec(String(name));
  if (m) return SUBJECTS.find((x) => x.toLowerCase() === m[1].toLowerCase());
  if (/^TMP-Climate-/i.test(name)) return "Climt";
  if (/^TMP-Sust/i.test(name)) return "Sust";
  return "AQ";
}

/**
 * The current name of a report that was stored under an older scheme (aq-snapshot-<org>-<from>-to-<to>.html, or the
 * week-number-without-"Wk" names), so records
 * that still carry the old file name (the run log's cost) can be matched to the renamed file. Full reports cannot be
 * derived from their old name (it has no dates); a name already in the new scheme is returned unchanged.
 */
function currentName(name) {
  // the scheme before weeks were written "Wk": ...-2-Oct26-... (a week of the month, no "Wk")
  const prev = /^((?:AQ|Climt|Sust)-(?:Full|Snap|Bench)-(?:.*-)?)(?<!Wk\d-)([1-5])-([A-Z][a-z]{2}\d\d)((?:-\d+orgs)?\.html)$/.exec(String(name));
  if (prev) name = `${prev[1]}Wk${prev[2]}-${prev[3]}${prev[4]}`;
  // the scheme with the week of the month (Wk4-Nov26, Wk1-4-Oct26, Wk2Sep-Wk1Oct26): the dates are in the name
  const parts = /^((?:AQ|Climt|Sust)-(?:Full|Snap|Bench)-)(.*?)((?:-\d+orgs)?\.html)$/.exec(String(name));
  if (parts) {
    for (const P of LEGACY_WEEKS) {
      const m = new RegExp(`(?:^|-)(${P})$`).exec(parts[2]);
      if (!m) continue;
      const r = datesOfLegacyWeeks(m[1]);
      if (r) return `${parts[1]}${parts[2].slice(0, parts[2].length - m[1].length)}${period(r.from, r.to)}${parts[3]}`;
    }
  }
  const d = /^aq-(snapshot|benchmark)-(.+)-(\d{4}-\d\d-\d\d)-to-(\d{4}-\d\d-\d\d)\.html$/i.exec(String(name));
  if (!d) return name;
  try { return reportName({ subject: "AQ", kind: d[1], dateFrom: d[3], dateTo: d[4], org: d[2] }); } catch { return name; }
}

// the ways a run of weeks was written with the week of the month
const LEGACY_WEEKS = ["Wk\\d-\\d-[A-Z][a-z]{2}\\d\\d", "Wk\\d-[A-Z][a-z]{2}\\d\\d", "Wk\\d[A-Z][a-z]{2}-Wk\\d[A-Z][a-z]{2}\\d\\d", "Wk\\d[A-Z][a-z]{2}\\d\\d-Wk\\d[A-Z][a-z]{2}\\d\\d"];

// The n-th Monday of a month.
const nthMonday = (year, month, n) => { const f = new Date(Date.UTC(year, month, 1)); return new Date(Date.UTC(year, month, 1 + ((8 - f.getUTCDay()) % 7) + 7 * (n - 1))); };
const iso = (d) => d.toISOString().slice(0, 10);

/** The dates of a period written with the week of the month: Wk4-Nov26, Wk1-4-Oct26, Wk2Sep-Wk1Oct26, Wk3Dec26-Wk2Jan27. */
function datesOfLegacyWeeks(p) {
  const mi = (m) => MON.indexOf(m);
  let m, from, lastMonday;
  if ((m = /^Wk(\d)-([A-Z][a-z]{2})(\d\d)$/.exec(p))) { from = nthMonday(2000 + +m[3], mi(m[2]), +m[1]); lastMonday = from; }
  else if ((m = /^Wk(\d)-(\d)-([A-Z][a-z]{2})(\d\d)$/.exec(p))) { from = nthMonday(2000 + +m[4], mi(m[3]), +m[1]); lastMonday = nthMonday(2000 + +m[4], mi(m[3]), +m[2]); }
  else if ((m = /^Wk(\d)([A-Z][a-z]{2})-Wk(\d)([A-Z][a-z]{2})(\d\d)$/.exec(p))) {
    const y2 = 2000 + +m[5], y1 = mi(m[2]) > mi(m[4]) ? y2 - 1 : y2;
    from = nthMonday(y1, mi(m[2]), +m[1]); lastMonday = nthMonday(y2, mi(m[4]), +m[3]);
  } else if ((m = /^Wk(\d)([A-Z][a-z]{2})(\d\d)-Wk(\d)([A-Z][a-z]{2})(\d\d)$/.exec(p))) { from = nthMonday(2000 + +m[3], mi(m[2]), +m[1]); lastMonday = nthMonday(2000 + +m[6], mi(m[5]), +m[4]); }
  else return null;
  return { from: iso(from), to: iso(new Date(lastMonday.getTime() + 6 * DAY)) };
}

module.exports = { reportName, interactiveName, period, legacyPeriod, datesOfLegacyWeeks, slug, subjectOfFramework, derivedKindOfName, subjectOfName, currentName, DERIVED_NAME };
