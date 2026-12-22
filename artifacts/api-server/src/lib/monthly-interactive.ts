import { logger } from "./logger.js";
import { getInteractiveDataset, getInteractiveIndex, putInteractiveDataset } from "./report-storage.js";
import { LEGACY_REPORT_ORGS, sameCohort } from "./report-cohort.js";

type Entry = {
  name?: string; dateFrom?: string; dateTo?: string; orgs?: number;
  periodType?: string; sourceWeeks?: string[]; partial?: boolean;
};
type Aeo = { source: string; note?: string; responses?: Array<{ model: string; question: string; text: string; week?: string }>; scores: Record<string, { score: number; mentions: number; models?: Record<string, { mentions: number; total: number }> }> };
type Dataset = {
  report: string | null; framework: string; dateFrom: string; dateTo: string;
  generatedAt: string; scopes: Array<{ id: string }>; orgs: string[]; unlabelled: number;
  posts: Array<Record<string, unknown>>; articles?: Array<Record<string, unknown>>;
  articlesSample?: boolean; scopeAeo?: Record<string, Aeo>;
  [key: string]: unknown;
};
const addDays = (day: string, n: number) => {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
function isWeek(e: Entry): e is Entry & { name: string; dateFrom: string; dateTo: string } {
  if (!e.name || !e.dateFrom || !e.dateTo || !/^All-Scope-1-week-/i.test(e.name)) return false;
  if (!/^\d{4}-\d\d-\d\d$/.test(e.dateFrom) || !/^\d{4}-\d\d-\d\d$/.test(e.dateTo)) return false;
  return new Date(e.dateFrom + "T00:00:00Z").getUTCDay() === 1 && addDays(e.dateFrom, 6) === e.dateTo;
}
function unique(items: Array<Record<string, unknown>>, kind: "post" | "article") {
  const seen = new Set<string>();
  return items.filter((r) => {
    const url = String(r.u ?? "").trim();
    const key = JSON.stringify([kind, r.o, url || [r.p ?? r.k, r.d, String(r.t ?? "").trim().toLowerCase()]]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function combine(weeks: Dataset[], names: string[], orgs: string[]): Dataset {
  const first = weeks[0], last = weeks[weeks.length - 1];
  const missing = weeks.map((w) => ({ dateFrom: w.dateFrom, dateTo: w.dateTo, organisations: orgs.filter((o) => !w.orgs.includes(o)) }));
  const ds: Dataset = {
    ...last, report: null, reportPeriod: "monthly", reportLabel: "Monthly (four weeks)",
    sourceWeeks: names, orgs, dateFrom: first.dateFrom, dateTo: last.dateTo,
    generatedAt: new Date().toISOString(),
    posts: unique(weeks.flatMap((w) => w.posts ?? []), "post"),
    articles: unique(weeks.flatMap((w) => w.articles ?? []), "article"),
    articlesSample: weeks.some((w) => w.articlesSample),
    unlabelled: weeks.reduce((n,w) => n + (Number(w.unlabelled) || 0), 0),
    coverage: {
      includedWeeks: weeks.length, expectedWeeks: 4, missingWeeks: [],
      organisationCounts: weeks.map((w) => w.dateFrom + " to " + w.dateTo + ": " + w.orgs.length + " organisations"),
      missingOrganisationsByWeek: missing.filter((w) => w.organisations.length),
      notes: [
        "Four consecutive saved weeks. Organisations absent from an earlier weekly cohort are not counted as zero.",
        ...(weeks.some((w) => w.articlesSample) ? ["Some source articles are marked as placeholders."] : []),
      ],
    },
  };
  delete ds.scopeAeo;
  const combined: Record<string, Aeo> = {};
  for (const scope of ["air-quality", "climate", "sustainability"]) {
    const scores: Aeo["scores"] = {};
    for (const org of orgs) {
      const models: Record<string, { mentions: number; total: number }> = {};
      for (const week of weeks) {
        const value = week.scopeAeo?.[scope]?.scores[org];
        for (const [model, v] of Object.entries(value?.models ?? {})) {
          if (!Number.isFinite(v.mentions) || !Number.isFinite(v.total) || v.total <= 0) continue;
          models[model] ??= { mentions: 0, total: 0 };
          models[model].mentions += v.mentions;
          models[model].total += v.total;
        }
      }
      const mentions = Object.values(models).reduce((n,v) => n + v.mentions, 0);
      const total = Object.values(models).reduce((n,v) => n + v.total, 0);
      if (total) scores[org] = { score: Math.round(100 * mentions / total), mentions, models };
    }
    if (Object.keys(scores).length) {
      const measured = weeks.filter((w) => w.scopeAeo?.[scope] && Object.keys(w.scopeAeo[scope].scores).length).length;
      combined[scope] = { source: "Saved weekly LLM measurements", scores,
        responses: weeks.flatMap((w) => (w.scopeAeo?.[scope]?.responses ?? []).map((r) => ({ ...r, week: w.dateTo }))),
        note: measured + " of " + weeks.length + " weeks contain LLM measurements for this scope. Scores include only saved model responses; coverage can vary by organisation." };
    }
  }
  if (Object.keys(combined).length) ds.scopeAeo = combined;
  return ds;
}

/** Publish the latest four complete consecutive weeks using saved data only. */
export async function publishMonthlyInteractiveIfReady(): Promise<string | null> {
  const all = await getInteractiveIndex() as Entry[];
  const entries = all.filter(isWeek).sort((a,b) => b.dateTo.localeCompare(a.dateTo) || (b.orgs ?? 0) - (a.orgs ?? 0));
  const cache = new Map<string, Promise<Dataset | null>>();
  const read = (name: string) => {
    if (!cache.has(name)) cache.set(name, (async () => {
      const body = await getInteractiveDataset(name);
      try { return body ? JSON.parse(body) as Dataset : null; } catch { return null; }
    })());
    return cache.get(name)!;
  };
  let anchor: (Entry & { name: string; dateFrom: string; dateTo: string }) | undefined;
  let latest: Dataset | null = null;
  for (const entry of entries) {
    const ds = await read(entry.name);
    if (!ds?.orgs?.length || ds.dateFrom !== entry.dateFrom || ds.dateTo !== entry.dateTo || sameCohort(ds.orgs, LEGACY_REPORT_ORGS)) continue;
    anchor = entry; latest = ds; break;
  }
  if (!anchor || !latest) return null;
  const orgs = latest.orgs;
  const weeks: Dataset[] = [latest], names = [anchor.name];
  let end = addDays(anchor.dateFrom, -1);
  for (let i = 1; i < 4; i++) {
    let found = false;
    for (const entry of entries.filter((e) => e.dateTo === end)) {
      const ds = await read(entry.name);
      if (!ds?.orgs?.length || ds.dateFrom !== entry.dateFrom || ds.dateTo !== entry.dateTo ||
          !ds.orgs.every((o) => orgs.includes(o))) continue;
      // A smaller historical cohort is allowed and explicitly recorded in coverage.
      weeks.unshift(ds); names.unshift(entry.name);
      end = addDays(entry.dateFrom, -1); found = true; break;
    }
    if (!found) return null;
  }
  const dateFrom = weeks[0].dateFrom, dateTo = latest.dateTo;
  const name = "All-Scope-Monthly-" + dateTo.replaceAll("-", "") + "-" + orgs.length + "orgs.json";
  const existing = all.find((e) => e.name === name && e.dateFrom === dateFrom && e.dateTo === dateTo &&
    JSON.stringify(e.sourceWeeks) === JSON.stringify(names));
  if (existing) return null;
  const ds = combine(weeks, names, orgs);
  const body = JSON.stringify(ds);
  const counts = Object.fromEntries(ds.scopes.map((s) => [s.id, ds.posts.filter((p) => p.s === s.id).length]));
  const articleCounts = Object.fromEntries(ds.scopes.map((s) => [s.id, (ds.articles ?? []).filter((a) => a.s === s.id).length]));
  const entry = {
    name, size: Math.round(Buffer.byteLength(body) / 1024), mtime: new Date().toISOString().slice(0, 16),
    dateFrom, dateTo, orgs: orgs.length, posts: ds.posts.length, articles: (ds.articles ?? []).length,
    counts, articleCounts, periodType: "monthly", sourceWeeks: names, partial: false,
  };
  if (!(await putInteractiveDataset(name, body, entry))) throw new Error("Could not publish monthly dataset " + name);
  logger.info({ name, dateFrom, dateTo, weeks: names, orgs: orgs.length }, "monthly-interactive: published from four saved weeks");
  return name;
}
export async function publishInteractiveWithMonthly(name: string, body: string, entry: Record<string, unknown>): Promise<boolean> {
  if (!(await putInteractiveDataset(name, body, entry))) return false;
  try { await publishMonthlyInteractiveIfReady(); }
  catch (err) { logger.warn({ err, weeklyName: name }, "monthly-interactive: rollup failed; weekly report remains published"); }
  return true;
}
