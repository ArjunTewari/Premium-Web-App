import { getReportContent, listReportDataFiles, getCheckpoint, listCheckpoints } from "./report-storage.js";
import { gunzipSync } from "node:zlib";
import { logger } from "./logger.js";

type Score = { score: number; mentions: number; models?: Record<string, { mentions: number; total: number }> };
type ScopeAeo = { source: string; note?: string; scores: Record<string, Score> };
type Dataset = {
  dateFrom: string; dateTo: string; orgs: string[];
  scopes?: { id: string }[]; scopeAeo?: Record<string, ScopeAeo>;
  posts?: { o: string; p: string; d: string; u: string; f?: number }[];
};
const PREFIX: Record<string, string> = { "air-quality": "AQ", climate: "Climt", sustainability: "Sust" };
const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
let fileCache: { at: number; files: string[] } | undefined;
const cache = new Map<string, { at: number; value: Promise<Record<string, ScopeAeo>> }>();
const TTL = 300000;

async function files() {
  if (fileCache && Date.now() - fileCache.at < TTL) return fileCache.files;
  const list = await listReportDataFiles();
  fileCache = { at: Date.now(), files: list };
  return list;
}

// Read only saved reports. Opening or changing a scope never runs an LLM query.
async function savedScopeAeo(ds: Dataset): Promise<Record<string, ScopeAeo>> {
  const result: Record<string, ScopeAeo> = { ...(ds.scopeAeo || {}) };
  const missing = Object.keys(PREFIX).filter((s) => !result[s]);
  if (!missing.length) return result;
  const end = new Date(ds.dateTo + "T00:00:00Z");
  if (!Number.isFinite(end.getTime())) return result;
  const month = months[end.getUTCMonth()], year = end.getUTCFullYear();
  const names = await files();
  await Promise.all(missing.map(async (scope) => {
    const prefix = PREFIX[scope] + "-Full-";
    const candidates = names.filter((n) => n.startsWith(prefix) &&
      (n.includes(month + year) || n.includes(month + String(year).slice(2))))
      .sort((a,b) => Number(/-(\d+)orgs\.json$/i.exec(b)?.[1] || 0) - Number(/-(\d+)orgs\.json$/i.exec(a)?.[1] || 0))
      .slice(0, 12);
    for (const name of candidates) {
      try {
        const body = await getReportContent(name);
        if (!body) continue;
        const report = JSON.parse(body);
        if (report.dateFrom !== ds.dateFrom || report.dateTo !== ds.dateTo || !report.scores) continue;
        const scores: Record<string, Score> = {};
        for (const org of ds.orgs) {
          const s = report.scores[org];
          if (s && typeof s.aeo === "number" && typeof s.mentions === "number")
            scores[org] = { score: s.aeo, mentions: s.mentions };
        }
        if (Object.keys(scores).length) {
          result[scope] = { source: name, note: "Saved scope report. Provider coverage was not recorded in the trend summary.", scores };
          break;
        }
      } catch { /* an unreadable saved report is not a zero measurement */ }
    }
  }));
  return result;
}

// Older interactive files do not carry audience sizes. Recover only those
// numbers from the already saved collection, when a matching checkpoint exists.
type AudienceWeek = { from: string; to: string; social: Map<string, Record<string, number>>; videos: Map<string, number> };
const audienceCache = new Map<string, { at: number; value: Promise<AudienceWeek[]> }>();
async function savedAudience(ds: Dataset): Promise<AudienceWeek[]> {
  if (!ds.posts?.some((p) => !p.f)) return [];
  const names = (await listCheckpoints()).filter((n) => /^ALLSCOPE-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}-[a-f0-9]{24}\.json\.gz$/.test(n));
  const weeks: AudienceWeek[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const match = /^ALLSCOPE-(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})-/.exec(name);
    if (!match || match[1] < ds.dateFrom || match[2] > ds.dateTo || seen.has(match[1] + match[2])) continue;
    try {
      const bytes = await getCheckpoint(name);
      if (!bytes) continue;
      const raw = JSON.parse(gunzipSync(bytes).toString("utf8"));
      if (raw.key !== name || !Array.isArray(raw.social)) continue;
      const social = new Map<string, Record<string, number>>(), videos = new Map<string, number>();
      for (const r of raw.social) social.set(r.org, {
        li: r.liData?.followers || 0, x: r.twData?.followers || 0, ig: r.igData?.followers || 0,
      });
      for (const y of raw.youtube || []) for (const v of y.videos || []) {
        if (v.url && !v.subsHidden && Number.isFinite(v.subscribers) && v.subscribers > 0)
          videos.set(y.org + "|" + v.url, v.subscribers);
      }
      weeks.push({ from: match[1], to: match[2], social, videos });
      seen.add(match[1] + match[2]);
    } catch { /* Missing or damaged checkpoints leave ER unavailable. */ }
  }
  return weeks;
}
async function audienceFor(ds: Dataset): Promise<AudienceWeek[]> {
  const key = ds.dateFrom + "|" + ds.dateTo;
  let item = audienceCache.get(key);
  if (!item || Date.now() - item.at >= TTL) {
    item = { at: Date.now(), value: savedAudience(ds).catch(() => []) };
    if (audienceCache.size >= 100) audienceCache.delete(audienceCache.keys().next().value!);
    audienceCache.set(key, item);
  }
  return item.value;
}

export async function enrichInteractiveDataset<T extends Dataset>(ds: T): Promise<T & { scopeAeo: Record<string, ScopeAeo> }> {
  const key = JSON.stringify([ds.dateFrom, ds.dateTo, [...(ds.orgs || [])].sort(), ds.scopeAeo || null]);
  let item = cache.get(key);
  if (!item || Date.now() - item.at >= TTL) {
    const value = savedScopeAeo(ds).catch((err) => {
      logger.warn({ err }, "Could not preload saved scope LLM metrics");
      return ds.scopeAeo || {};
    });
    item = { at: Date.now(), value };
    if (cache.size >= 100) cache.delete(cache.keys().next().value!);
    cache.set(key, item);
  }
  const [scopeAeo, weeks] = await Promise.all([item.value, audienceFor(ds)]);
  const posts = ds.posts?.map((p) => {
    if (p.f) return p;
    const day = String(p.d).slice(0, 10);
    const week = weeks.find((w) => day >= w.from && day <= w.to);
    const f = p.p === "yt" ? week?.videos.get(p.o + "|" + p.u) : week?.social.get(p.o)?.[p.p];
    return f && Number.isFinite(f) && f > 0 ? { ...p, f } : p;
  });
  return { ...ds, ...(posts ? { posts } : {}), scopeAeo };
}
