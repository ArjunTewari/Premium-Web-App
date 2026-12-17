import { logger } from "./logger.js";
import { getInteractiveDataset, getInteractiveIndex, putInteractiveDataset } from "./report-storage.js";

type WeeklyIndexEntry = {
  name?: string;
  dateFrom?: string;
  dateTo?: string;
  orgs?: number;
  [key: string]: unknown;
};
type InteractiveDataset = {
  report: string | null;
  framework: string;
  dateFrom: string;
  dateTo: string;
  generatedAt: string;
  scopes: unknown[];
  scopeInfo?: unknown[];
  scopeAeo?: Record<string, { source: string; note?: string; scores: Record<string, { score: number; mentions: number; models?: Record<string, { mentions: number; total: number }> }> }>;
  articles?: Array<Record<string, unknown>>;
  articlesSample?: boolean;
  orgs: string[];
  unlabelled: number;
  posts: Array<Record<string, unknown>>;
  [key: string]: unknown;
};

const DAY_MS = 86_400_000;
const isoDay = (value: Date) => value.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return isoDay(date);
};
const isMonday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 1;
const dateDistance = (a: string, b: string) => Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / DAY_MS);

function isFullWeek(entry: WeeklyIndexEntry): entry is WeeklyIndexEntry & { name: string; dateFrom: string; dateTo: string } {
  return !!entry.name && !!entry.dateFrom && !!entry.dateTo && dateDistance(entry.dateFrom, entry.dateTo) === 6 && isMonday(entry.dateFrom) && /^All-Scope-1-week-/i.test(entry.name);
}

function sameOrganisations(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const expected = [...b].sort();
  return [...a].sort().every((org, i) => org === expected[i]);
}

function stableKey(record: Record<string, unknown>, type: "post" | "article"): string {
  const org = String(record.o ?? "");
  const url = String(record.u ?? "").trim();
  if (url) return `${type}|${org}|${url}`;
  return `${type}|${org}|${String(record.p ?? record.k ?? "")}|${String(record.d ?? "")}|${String(record.t ?? "").trim().toLowerCase()}`;
}

function combine(weeks: InteractiveDataset[], name: string): InteractiveDataset {
  const first = weeks[0], last = weeks[weeks.length - 1];
  const unique = <T extends Record<string, unknown>>(items: T[], kind: "post" | "article") => {
    const seen = new Set<string>();
    return items.filter((item) => {
      const key = stableKey(item, kind);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const ds: InteractiveDataset = {
    ...first,
    report: null,
    reportPeriod: "monthly",
    reportLabel: "Monthly (four weeks)",
    sourceWeeks: weeks.map((w) => w.report),
    dateFrom: first.dateFrom,
    dateTo: last.dateTo,
    generatedAt: new Date().toISOString(),
    posts: unique(weeks.flatMap((w) => w.posts ?? []), "post"),
    articles: unique(weeks.flatMap((w) => w.articles ?? []), "article"),
    unlabelled: weeks.reduce((n, w) => n + (Number(w.unlabelled) || 0), 0),
  };
  // Never inherit the first week's LLM scores as if they covered the month.
  delete ds.scopeAeo;
  const combined: NonNullable<InteractiveDataset["scopeAeo"]> = {};
  for (const scope of ["air-quality", "climate", "sustainability"]) {
    const parts = weeks.map((w) => w.scopeAeo?.[scope]);
    if (parts.some((p) => !p)) continue;
    const scores: NonNullable<InteractiveDataset["scopeAeo"]>[string]["scores"] = {};
    for (const org of ds.orgs) {
      const values = parts.map((p) => p?.scores[org]);
      if (values.some((v) => !v || !v.models || !Object.keys(v.models).length)) continue;
      const models: Record<string, { mentions: number; total: number }> = {};
      for (const value of values) for (const [model, v] of Object.entries(value!.models!)) {
        models[model] ??= { mentions: 0, total: 0 };
        models[model].mentions += v.mentions;
        models[model].total += v.total;
      }
      const mentions = Object.values(models).reduce((n, v) => n + v.mentions, 0);
      const total = Object.values(models).reduce((n, v) => n + v.total, 0);
      if (total) scores[org] = { score: Math.round(mentions / total * 100), mentions, models };
    }
    if (Object.keys(scores).length) combined[scope] = { source: "Combined weekly LLM measurements", scores,
      note: "Counts combine separate weekly probes; they are not a single monthly probe." };
  }
  if (Object.keys(combined).length) ds.scopeAeo = combined;
  return ds;
}

/**
 * After a weekly All-Scope dataset is saved, publish a 4-week rollup only if
 * there are four consecutive Mon-Sun weekly datasets for the same org set.
 * This reads and writes GitHub report storage only; it never calls collection APIs.
 */
export async function publishMonthlyInteractiveIfReady(): Promise<string | null> {
  const rawIndex = await getInteractiveIndex();
  const entries = (rawIndex as WeeklyIndexEntry[]).filter(isFullWeek);
  if (!entries.length) return null;
  entries.sort((a, b) => (b.dateTo ?? "").localeCompare(a.dateTo ?? ""));

  const byEnd = new Map<string, WeeklyIndexEntry>();
  for (const entry of entries) if (!byEnd.has(entry.dateTo)) byEnd.set(entry.dateTo, entry);
  for (const newest of entries) {
    const starts = [newest];
    for (let i = 1; i < 4; i++) {
      const previous = byEnd.get(addDays(starts[i - 1].dateFrom!, -1));
      if (!previous || !isFullWeek(previous)) break;
      starts.push(previous);
    }
    if (starts.length !== 4) continue;
    const ordered = [...starts].reverse();
    const datasets: InteractiveDataset[] = [];
    for (const entry of ordered) {
      const body = await getInteractiveDataset(entry.name!);
      if (!body) { datasets.length = 0; break; }
      try { datasets.push(JSON.parse(body) as InteractiveDataset); } catch { datasets.length = 0; break; }
    }
    if (datasets.length !== 4) continue;
    const orgs = datasets[0].orgs ?? [];
    if (!orgs.length || datasets.some((ds, i) => !sameOrganisations(orgs, ds.orgs ?? []) || ds.dateFrom !== ordered[i].dateFrom || ds.dateTo !== ordered[i].dateTo)) continue;

    const dateFrom = datasets[0].dateFrom, dateTo = datasets[3].dateTo;
    const existing = (rawIndex as WeeklyIndexEntry[]).some((e) => e.dateFrom === dateFrom && e.dateTo === dateTo && e.orgs === orgs.length && !e.partial && (e.periodType === "monthly" || /^All-Scope-(?:4-week|Monthly)-/i.test(String(e.name))));
    if (existing) return null;

    const name = `All-Scope-Monthly-${dateTo.replaceAll("-", "")}-${orgs.length}orgs.json`;
    const dataset = combine(datasets, name);
    const body = JSON.stringify(dataset);
    const counts = Object.fromEntries(dataset.scopes.map((scope) => {
      const id = (scope as { id?: string }).id ?? "";
      return [id, dataset.posts.filter((post) => post.s === id).length];
    }));
    const articleCounts = Object.fromEntries(dataset.scopes.map((scope) => {
      const id = (scope as { id?: string }).id ?? "";
      return [id, (dataset.articles ?? []).filter((article) => article.s === id).length];
    }));
    const entry = {
      name,
      size: Math.round(Buffer.byteLength(body) / 1024),
      mtime: new Date().toISOString().slice(0, 16),
      dateFrom,
      dateTo,
      orgs: orgs.length,
      posts: dataset.posts.length,
      articles: (dataset.articles ?? []).length,
      counts,
      articleCounts,
      periodType: "monthly",
      sourceWeeks: ordered.map((week) => week.name),
    };
    if (!(await putInteractiveDataset(name, body, entry))) throw new Error(`Could not publish monthly dataset ${name}`);
    logger.info({ name, dateFrom, dateTo, weeks: ordered.map((week) => week.name), orgs: orgs.length }, "monthly-interactive: published from four saved weeks");
    return name;
  }
  return null;
}

/** Publish weekly data first, then opportunistically publish a monthly rollup. */
export async function publishInteractiveWithMonthly(name: string, body: string, entry: Record<string, unknown>): Promise<boolean> {
  if (!(await putInteractiveDataset(name, body, entry))) return false;
  try {
    const monthlyName = await publishMonthlyInteractiveIfReady();
    if (monthlyName) logger.info({ weeklyName: name, monthlyName }, "monthly-interactive: weekly run created a monthly report");
  } catch (err) {
    logger.warn({ err, weeklyName: name }, "monthly-interactive: rollup failed; weekly report remains published");
  }
  return true;
}
