import { logger } from "./logger.js";

// ── GitHub-backed report storage ────────────────────────────────────────────
// Generated report HTML used to live only on the Railway volume, growing
// without bound. It's now pushed to a dedicated GitHub repo instead — the
// repo is storage only, not app source. Local disk is still used as a
// write-through cache: a report is written locally first (pipeline.js is
// unchanged there), then routes/pipeline.ts uploads it here and deletes the
// local copy on success, so an upload hiccup never loses an already-paid-for
// report — it just stays local until the next successful upload attempt.
//
// A `manifest.json` at the repo root tracks {name, size, mtime} for every
// uploaded report so the Reports tab can list them with a single API call
// instead of paying for a directory listing (or a commit-date lookup) per
// file. Report content lives under `reports/<name>`.

const DEFAULT_REPO = "ArjunTewari/emerald-ai-reports";
const DEFAULT_BRANCH = "main";

function repo(): string {
  return process.env.GITHUB_REPORTS_REPO || DEFAULT_REPO;
}
function branch(): string {
  return process.env.GITHUB_REPORTS_BRANCH || DEFAULT_BRANCH;
}

export function isConfigured(): boolean {
  return !!process.env.GITHUB_REPORTS_TOKEN;
}

async function githubRequest(path: string, init?: RequestInit): Promise<Response | null> {
  const token = process.env.GITHUB_REPORTS_TOKEN;
  if (!token) return null;
  try {
    return await fetch(`https://api.github.com/repos/${repo()}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(init?.headers as Record<string, string> | undefined),
      },
      signal: AbortSignal.timeout(20000),
    });
  } catch (err) {
    logger.warn({ err, path }, "GitHub report-storage request errored");
    return null;
  }
}

async function getFileSha(path: string): Promise<string | undefined> {
  const res = await githubRequest(`/contents/${path}?ref=${branch()}`);
  if (!res || !res.ok) return undefined;
  const body = (await res.json().catch(() => ({}))) as { sha?: string };
  return body.sha;
}

// Create-or-update a file. Retries a few times on a sha conflict (another
// write landed between our GET and PUT) by re-fetching the latest sha —
// uploads are rare/slow relative to this window, so this is a safety net
// for concurrent runs, not the common case.
async function putFile(path: string, content: string | Buffer, message: string): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const sha = await getFileSha(path);
    const res = await githubRequest(`/contents/${path}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        content: (Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8")).toString("base64"),
        branch: branch(),
        ...(sha ? { sha } : {}),
      }),
    });
    if (res?.ok) return true;
    if (res?.status === 409 || res?.status === 422) continue; // stale sha — retry
    logger.warn({ path, status: res?.status }, "GitHub report-storage write failed");
    return false;
  }
  logger.warn({ path }, "GitHub report-storage write failed after retries");
  return false;
}

export interface StoredReportMeta {
  name: string;
  size: number; // KB, matching the local-disk listing's units
  mtime: string; // ISO, sliced to 16 chars — matches the local-disk listing's format
  /** Client-facing price in rupees — set for benchmark / snapshot reports. */
  priceInr?: number;
}

interface Manifest {
  reports: StoredReportMeta[];
}

async function getManifest(): Promise<{ manifest: Manifest; sha?: string }> {
  const res = await githubRequest(`/contents/manifest.json?ref=${branch()}`);
  if (!res || !res.ok) return { manifest: { reports: [] }, sha: undefined };
  const body = (await res.json().catch(() => null)) as { content?: string; sha?: string } | null;
  if (!body?.content) return { manifest: { reports: [] }, sha: body?.sha };
  try {
    const decoded = Buffer.from(body.content, "base64").toString("utf8");
    const parsed = JSON.parse(decoded) as Manifest;
    return { manifest: { reports: Array.isArray(parsed.reports) ? parsed.reports : [] }, sha: body.sha };
  } catch {
    return { manifest: { reports: [] }, sha: body.sha };
  }
}

// Upload one report's content and record it in the manifest. Returns true
// only once both the file and the manifest update succeeded.
export async function uploadReport(name: string, content: string, priceInr?: number): Promise<boolean> {
  if (!isConfigured()) return false;

  const wrote = await putFile(`reports/${name}`, content, `Add report: ${name}`);
  if (!wrote) return false;

  const size = Math.round(Buffer.byteLength(content, "utf8") / 1024);
  const mtime = new Date().toISOString().slice(0, 16);

  for (let attempt = 0; attempt < 3; attempt++) {
    const { manifest, sha } = await getManifest();
    const next: Manifest = {
      reports: [...manifest.reports.filter((r) => r.name !== name), { name, size, mtime, ...(priceInr !== undefined ? { priceInr } : {}) }],
    };
    const res = await githubRequest(`/contents/manifest.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Update manifest: ${name}`,
        content: Buffer.from(JSON.stringify(next, null, 2), "utf8").toString("base64"),
        branch: branch(),
        ...(sha ? { sha } : {}),
      }),
    });
    if (res?.ok) return true;
    if (res?.status === 409 || res?.status === 422) continue; // stale sha — retry
    logger.warn({ name, status: res?.status }, "GitHub manifest update failed");
    return false;
  }
  logger.warn({ name }, "GitHub manifest update failed after retries");
  return false;
}

async function deleteFile(filePath: string, message: string): Promise<"deleted" | "missing" | "failed"> {
  const sha = await getFileSha(filePath);
  if (!sha) return "missing";
  const res = await githubRequest(`/contents/${filePath}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, sha, branch: branch() }),
  });
  if (res?.ok) return "deleted";
  logger.warn({ filePath, status: res?.status }, "GitHub report-storage delete failed");
  return "failed";
}

export interface DeleteReportResult {
  html: "deleted" | "missing" | "failed";
  data: "deleted" | "missing" | "failed";
  manifest: boolean;
}

// Remove a report from storage: its HTML, its trend-data JSON (what the Trends
// tab reads) and its manifest entry. The repo's git history still holds the old
// content, so a deletion can be recovered by hand if it was a mistake.
export async function deleteReport(name: string): Promise<DeleteReportResult> {
  const result: DeleteReportResult = { html: "missing", data: "missing", manifest: false };
  if (!isConfigured()) return result;

  result.html = await deleteFile(`reports/${name}`, `Delete report: ${name}`);
  if (result.html === "failed") return result;

  // Trend data first: it is what makes a deleted report keep showing up in Trends.
  result.data = await deleteFile(`reports/${name.replace(/\.html$/i, ".json")}`, `Delete report data: ${name}`);

  for (let attempt = 0; attempt < 3; attempt++) {
    const { manifest, sha } = await getManifest();
    if (!manifest.reports.some((r) => r.name === name)) { result.manifest = true; break; }
    const next: Manifest = { reports: manifest.reports.filter((r) => r.name !== name) };
    const res = await githubRequest(`/contents/manifest.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Update manifest: remove ${name}`,
        content: Buffer.from(JSON.stringify(next, null, 2), "utf8").toString("base64"),
        branch: branch(),
        ...(sha ? { sha } : {}),
      }),
    });
    if (res?.ok) { result.manifest = true; break; }
    if (res?.status === 409 || res?.status === 422) continue;
    break;
  }
  return result;
}

export async function listReports(): Promise<StoredReportMeta[]> {
  if (!isConfigured()) return [];
  const { manifest } = await getManifest();
  return manifest.reports;
}

// Raw content fetch — sidesteps the Contents API's base64-in-JSON response,
// which GitHub caps well under our report sizes can reasonably reach.
export async function getReportContent(name: string): Promise<string | null> {
  if (!isConfigured()) return null;
  const res = await githubRequest(`/contents/reports/${encodeURIComponent(name)}?ref=${branch()}`, {
    headers: { Accept: "application/vnd.github.raw+json" },
  });
  if (!res || !res.ok) return null;
  return await res.text();
}

// ── Per-report trend data (small JSON, one per report, alongside its HTML) ──
// Not tracked in manifest.json — that file only backs the Reports tab's HTML
// listing. The trends dashboard instead lists reports/*.json directly.
export async function uploadReportData(name: string, data: unknown): Promise<boolean> {
  if (!isConfigured()) return false;
  return putFile(`reports/${name}`, JSON.stringify(data, null, 2), `Add report data: ${name}`);
}

export async function listReportDataFiles(): Promise<string[]> {
  if (!isConfigured()) return [];
  const res = await githubRequest(`/contents/reports?ref=${branch()}`);
  if (!res || !res.ok) return [];
  const body = (await res.json().catch(() => null)) as { name?: string; type?: string }[] | null;
  if (!Array.isArray(body)) return [];
  return body
    .filter((f) => f.type === "file" && typeof f.name === "string" && f.name.endsWith(".json"))
    .map((f) => f.name as string);
}

// ── Interactive posts: every social post of a period, each in one scope (see pipeline/post-scopes.js) ──
// interactive/index.json lists them (what the Interactive tab shows); interactive/<name>.json is one period's posts.
// Kept apart from reports/ so the Reports and Trends tabs never list them.
export async function getInteractiveIndex(): Promise<unknown[]> {
  if (!isConfigured()) return [];
  const res = await githubRequest(`/contents/interactive/index.json?ref=${branch()}`, { headers: { Accept: "application/vnd.github.raw+json" } });
  if (!res || !res.ok) return [];
  try {
    const body = JSON.parse(await res.text()) as { reports?: unknown[] };
    return Array.isArray(body.reports) ? body.reports : [];
  } catch { return []; }
}

export async function getInteractiveDataset(name: string): Promise<string | null> {
  if (!isConfigured()) return null;
  if (!/^[A-Za-z0-9._-]+\.json$/.test(name) || name === "index.json") return null;
  const res = await githubRequest(`/contents/interactive/${encodeURIComponent(name)}?ref=${branch()}`, { headers: { Accept: "application/vnd.github.raw+json" } });
  if (!res || !res.ok) return null;
  return await res.text();
}

// Publish one Interactive dataset: the file, then its line in interactive/index.json (replacing an earlier line of the same
// name). The index is re-read and written again if another write landed in between. True only when both were written.
export async function putInteractiveDataset(name: string, body: string, entry: Record<string, unknown>): Promise<boolean> {
  if (!isConfigured()) return false;
  if (!/^[A-Za-z0-9._-]+\.json$/.test(name) || name === "index.json") return false;
  if (!(await putFile(`interactive/${name}`, body, `Add interactive dataset: ${name}`))) return false;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await githubRequest(`/contents/interactive/index.json?ref=${branch()}`);
    let sha: string | undefined;
    let reports: { name?: string }[] = [];
    if (res && res.ok) {
      const cur = (await res.json().catch(() => null)) as { content?: string; sha?: string } | null;
      sha = cur?.sha;
      try { reports = (JSON.parse(Buffer.from(cur?.content ?? "", "base64").toString("utf8")) as { reports?: { name?: string }[] }).reports ?? []; } catch { reports = []; }
    } else if (res && res.status !== 404) {
      return false; // could not read the index: do not overwrite it blind
    }
    const next = [...reports.filter((r) => r.name !== name), entry as { name?: string }];
    const put = await githubRequest(`/contents/interactive/index.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Update interactive index: ${name}`,
        content: Buffer.from(JSON.stringify({ reports: next }, null, 2), "utf8").toString("base64"),
        branch: branch(),
        ...(sha ? { sha } : {}),
      }),
    });
    if (put?.ok) return true;
    if (put?.status === 409 || put?.status === 422) continue;
    logger.warn({ status: put?.status }, "GitHub interactive index write failed");
    return false;
  }
  return false;
}

// ── Checkpoints: the data a run collected (gzipped JSON), kept under raw/ ──
// Separate from reports/ so the Reports and Trends tabs never list them. See
// pipeline/checkpoint.js: a later run can resume from one without fetching again.
export async function uploadCheckpoint(name: string, data: Buffer): Promise<boolean> {
  if (!isConfigured()) return false;
  return putFile(`raw/${name}`, data, `Add collected data: ${name}`);
}

export async function getCheckpoint(name: string): Promise<Buffer | null> {
  if (!isConfigured()) return null;
  const res = await githubRequest(`/contents/raw/${encodeURIComponent(name)}?ref=${branch()}`, {
    headers: { Accept: "application/vnd.github.raw+json" },
  });
  if (!res || !res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

// All-Scope collections are saved before classification and reused on retry.
export async function readAllScopeCollection(name: string): Promise<Buffer | null> {
  if (!/^ALLSCOPE-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}-[a-f0-9]{24}\.json\.gz$/.test(name))
    throw new Error("Invalid All-Scope collection name");
  if (!isConfigured()) throw new Error("All-Scope checkpoint storage is not configured");
  const res = await githubRequest(`/contents/raw/${encodeURIComponent(name)}?ref=${branch()}`, {
    headers: { Accept: "application/vnd.github.raw+json" },
  });
  if (res?.status === 404) return null;
  if (!res?.ok) throw new Error("Could not check for a saved All-Scope collection. No new fetch was started.");
  return Buffer.from(await res.arrayBuffer());
}

export async function listCheckpoints(): Promise<string[]> {
  if (!isConfigured()) return [];
  const res = await githubRequest(`/contents/raw?ref=${branch()}`);
  if (!res || !res.ok) return [];
  const body = (await res.json().catch(() => null)) as { name?: string; type?: string }[] | null;
  if (!Array.isArray(body)) return [];
  return body.filter((f) => f.type === "file" && typeof f.name === "string").map((f) => f.name as string);
}
