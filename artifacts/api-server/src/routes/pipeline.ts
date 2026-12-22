import { Router, type IRouter, type Request, type Response } from "express";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db, usersTable, orgHandlesTable, reportLogsTable } from "@workspace/db";
import { requireAuth } from "../middleware/require-auth.js";
import { type ReportTrendSummary, runAllScopes, frameworkIds, listFrameworks, parseCheckpointName, unpackCheckpoint, checkpointMismatch, checkpointFingerprint, checkpointRecountable } from "../pipeline/index.js";
import { generateAndDeliverReport, loadReportHtml, persistReportToGithub, OUT_DIR } from "../lib/generate-report.js";
import { getCheckpoint, listCheckpoints, putInteractiveDataset, isConfigured as isGithubConfigured } from "../lib/report-storage.js";
import { CODEX_VIA_CLI } from "../lib/preflight.js";
import { currentReportName, deriveReport, listReportOrgs, parseReportType, priceForType, reportPeriod, reportTypeOfName, reportTypeOfHtml, withReportTag, renderInteractive, INTERACTIVE_TOPICS, type InteractiveTopic } from "../lib/report-types.js";
import { toClientView } from "../lib/client-view.js";
import { sendReportFileEmail, sendInteractiveReportEmail } from "../lib/mailer.js";
import {
  listReports,
  listReportDataFiles,
  getReportContent,
  deleteReport,
  getInteractiveIndex,
  getInteractiveDataset,
} from "../lib/report-storage.js";
import { isSampleReport } from "../lib/seed-sample-reports.js";
// @ts-ignore — CommonJS module
import _interactiveTrend from "../pipeline/interactive-trend.js";
const { trendSummaryOfDataset, weeklySlicesOfDataset } = _interactiveTrend as {
  trendSummaryOfDataset: (ds: unknown, file?: string, scope?: string, trendSubject?: string) => unknown;
  weeklySlicesOfDataset: (ds: unknown) => unknown[];
};
import { logger } from "../lib/logger.js";
import { publishInteractiveWithMonthly } from "../lib/monthly-interactive.js";
import { enrichInteractiveDataset } from "../lib/interactive-scope-insights.js";

// Fallback report period when the client doesn't send one — a rolling month
// ending today, computed fresh on every request instead of a fixed date. The
// web app always sends real dates now; this only guards direct API calls.
function defaultDateRange(): { from: string; to: string } {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const to = new Date();
  const from = new Date(to);
  from.setMonth(from.getMonth() - 1);
  return { from: iso(from), to: iso(to) };
}

const router: IRouter = Router();

// Organisations allowed in one manual run (the weekly scheduler has no limit).
const MAX_ORGS_PER_RUN = 25;

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

// ── In-memory run result store ────────────────────────────────────────────────
// Survives the SSE connection being killed by the 5-min proxy timeout.
// The pipeline keeps running after the client disconnects; when it finishes
// it writes the result here so the frontend can poll and retrieve it.
type RunStatus =
  | { status: "running" }
  | { status: "done"; htmlName: string; costInr: number; interactiveName?: string }
  | { status: "error"; msg: string }
  | { status: "cancelled" };

const runStore = new Map<string, RunStatus>();

// One AbortController per in-flight run, keyed by runId — lets the /run/cancel
// route signal the pipeline to stop. Removed as soon as the run ends (success,
// error, or cancellation), so this never holds more entries than runStore's
// "running" rows.
const runControllers = new Map<string, AbortController>();

// Evict entries older than 2 hours to prevent unbounded memory growth.
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id] of runStore) {
    const ts = parseInt(id.split("-")[0] ?? "0", 16);
    if (ts < cutoff / 1000) runStore.delete(id);
  }
}, 30 * 60 * 1000);

// ── GET /run/status/:runId — poll for result after SSE drop ──────────────────
router.get("/run/status/:runId", requireAuth, (req: Request, res: Response) => {
  const entry = runStore.get(String(req.params.runId));
  if (!entry) return res.status(404).json({ status: "not_found" });
  return res.json(entry);
});

// ── POST /run/cancel/:runId — stop an in-flight report generation ────────────
router.post("/run/cancel/:runId", requireAuth, (req: Request, res: Response) => {
  const runId = String(req.params.runId || "").trim();
  const controller = runControllers.get(runId);
  if (!controller) return res.status(404).json({ error: "Run not found or already finished" });
  controller.abort();
  return res.json({ status: "ok" });
});

// ── POST /run ─────────────────────────────────────────────────────────────────
router.post("/run", requireAuth, async (req: Request, res: Response) => {
  const body = req.body || {};

  const cfg = {
    ORGS: Array.isArray(body.orgs)
      ? body.orgs.filter(Boolean)
      : (body.orgs || "").split(",").map((s: string) => s.trim()).filter(Boolean),
    DATE_FROM: body.dateFrom || defaultDateRange().from,
    DATE_TO: body.dateTo || defaultDateRange().to,
    CLIENT_NAME: body.clientName || "Chetan Bhattacharji",
    SCOPE_KEYWORDS: Array.isArray(body.scopeKeywords) ? body.scopeKeywords : [],
    AEO_QUERIES: Array.isArray(body.aeoQueries) && body.aeoQueries.length > 0 ? body.aeoQueries.filter(Boolean) : [],
    SERPER_KEY: body.serperKey || process.env.SERPER_KEY || "",
    CLAUDE_KEY: CODEX_VIA_CLI,
    OPENAI_KEY: body.openaiKey || process.env.OPENAI_KEY || "",
    PERPLEXITY_KEY: body.perplexityKey || process.env.PERPLEXITY_KEY || "",
    GEMINI_KEY: body.geminiKey || process.env.GEMINI_KEY || "",
    EXA_API_KEY: process.env.EXA_API_KEY || "",
    YOUTUBE_KEY: process.env.YOUTUBE_KEY || "",
    TWITTER_KEY: process.env.X_BEARER_TOKEN || "",
    APIDIRECT_KEY: process.env.APIDIRECT_KEY || "",
    // Social handles come from the shared org_handles table below (the single
    // source of truth every account edits). Any handle maps in the request body
    // are treated as a per-run override, merged on top.
    ORG_YT_HANDLES: {} as Record<string, string>,
    ORG_TW_HANDLES: {} as Record<string, string>,
    ORG_IG_HANDLES: {} as Record<string, string>,
    ORG_LI_HANDLES: {} as Record<string, string>,
    X_BEARER_TOKEN: process.env.X_BEARER_TOKEN || "",
    META_ACCESS_TOKEN: process.env.META_ACCESS_TOKEN || "",
    IG_BUSINESS_ACCOUNT_ID: process.env.IG_BUSINESS_ACCOUNT_ID || "",
    FRAMEWORK: typeof body.framework === "string" && body.framework ? body.framework : "air-quality",
    outDir: OUT_DIR,
  };

  if (!cfg.ORGS.length) cfg.ORGS = ["Council on Energy, Environment and Water", "CSTEP"];
  // The old behaviour silently kept the first 20 orgs and dropped the rest (the
  // app lists orgs alphabetically, so the last one vanished from the report with
  // no message). Refuse instead of truncating, so the user can see and decide.
  if (cfg.ORGS.length > MAX_ORGS_PER_RUN)
    return res.status(400).json({ error: `A run can include at most ${MAX_ORGS_PER_RUN} organisations; ${cfg.ORGS.length} were selected.` });

  // "all" is the All scopes run: every post and article of the period, on any subject, sorted into scopes. It makes the long
  // report (Press + Social, Client View layout; Reports tab) and publishes the Interactive dataset. The report type, scope keywords,
  // AI-search questions and saved data do not apply.
  const allScopes = cfg.FRAMEWORK === "all";
  if (!allScopes && !frameworkIds().includes(cfg.FRAMEWORK))
    return res.status(400).json({ error: `Unknown framework "${cfg.FRAMEWORK}". Available: ${[...new Set([...frameworkIds(), "all"])].join(", ")}.` });
  if (allScopes) {
    if (body.resumeFrom) return res.status(400).json({ error: "An All scopes run does not use saved data." });
    if (body.reportType && body.reportType !== "full") return res.status(400).json({ error: "An All scopes run makes the long report and Interactive data, not a benchmark or snapshot." });
    if (!isGithubConfigured()) return res.status(400).json({ error: "The reports store is not configured, so the Interactive data could not be published." });
    if (!cfg.APIDIRECT_KEY) return res.status(400).json({ error: "APIDIRECT_KEY is required to collect the social posts." });
    cfg.SCOPE_KEYWORDS = [];
    cfg.AEO_QUERIES = [];
  }

  // Resume from saved data (see pipeline/checkpoint.js): nothing is fetched again.
  // The file must exist and must have been saved for exactly this run.
  if (!allScopes && body.resumeFrom !== undefined && body.resumeFrom !== null && body.resumeFrom !== "") {
    const wanted = String(body.resumeFrom);
    if (!parseCheckpointName(wanted)) return res.status(400).json({ error: "resumeFrom is not a saved-data file name." });
    let buf: Buffer | null = null;
    try { buf = fs.readFileSync(path.join(OUT_DIR, wanted)); } catch { buf = await getCheckpoint(wanted); }
    if (!buf) return res.status(404).json({ error: "The saved data was not found." });
    let chk;
    try { chk = unpackCheckpoint(buf); } catch (e) { return res.status(400).json({ error: (e as Error).message }); }
    if (!checkpointRecountable(chk)) {
      return res.status(400).json({ error: "This saved data was collected before posts were kept with it, so the current counting rules cannot be applied to it. It holds posts counted under the old rules (off-topic and repeated posts included), which the audit rejects, and it cannot be corrected. Run a normal fetch for this window instead; saved data from 19-25 Oct onwards can be resumed." });
    }
    // The saved data defines its own scope keywords and AI-search questions (the scheduled Monday run
    // and the form use different lists, and the data was collected with whichever ran). Resuming uses
    // the saved ones, so the report states exactly what was used; only the subject area, dates and
    // organisations must match.
    const saved = (chk as { fingerprint: { scopeKeywords?: string[]; aeoQueries?: string[] } }).fingerprint;
    cfg.SCOPE_KEYWORDS = [...(saved.scopeKeywords || [])];
    cfg.AEO_QUERIES = [...(saved.aeoQueries || [])];
    const why = checkpointMismatch(chk, checkpointFingerprint(cfg, cfg.FRAMEWORK));
    if (why.length) return res.status(400).json({ error: `The saved data was collected for a different run (${why.join("; ")}).` });
    (cfg as { resumeCheckpoint?: unknown }).resumeCheckpoint = chk;
  }

  // Report type: "full" (default) or a one-org "benchmark" / "snapshot" view of
  // `subjectOrg`, which must be one of the orgs in this run. Checked before any
  // paid work starts.
  const reportType = parseReportType(body.reportType);
  if (!reportType) return res.status(400).json({ error: "reportType must be full, benchmark or snapshot." });
  let subjectOrg: string | null = null;
  if (reportType !== "full") {
    const want = String(body.subjectOrg || "").trim().toLowerCase();
    subjectOrg = cfg.ORGS.find((o: string) => o.toLowerCase() === want) ?? null;
    if (!subjectOrg) return res.status(400).json({ error: "Choose a subject organisation from the organisations in this run." });
    if (cfg.ORGS.length < 2) return res.status(400).json({ error: "A benchmark needs at least one other organisation to compare against." });
  }

  // Load the shared handle list (latest for every account), then layer any
  // per-run overrides from the request body on top.
  try {
    const rows = await db.select().from(orgHandlesTable);
    for (const r of rows) {
      if (r.youtube) cfg.ORG_YT_HANDLES[r.org] = r.youtube;
      if (r.twitter) cfg.ORG_TW_HANDLES[r.org] = r.twitter;
      if (r.instagram) cfg.ORG_IG_HANDLES[r.org] = r.instagram;
      if (r.linkedin) cfg.ORG_LI_HANDLES[r.org] = r.linkedin;
    }
  } catch (e) {
    console.error("Failed to load org_handles — proceeding with body handles only:", e);
  }
  const mergeOverride = (target: Record<string, string>, src: unknown) => {
    if (src && typeof src === "object" && !Array.isArray(src)) {
      for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
        if (typeof v === "string" && v.trim()) target[k] = v.trim();
      }
    }
  };
  mergeOverride(cfg.ORG_YT_HANDLES, body.orgYtHandles);
  mergeOverride(cfg.ORG_TW_HANDLES, body.orgTwHandles);
  mergeOverride(cfg.ORG_IG_HANDLES, body.orgIgHandles);
  mergeOverride(cfg.ORG_LI_HANDLES, body.orgLiHandles);

  // Article discovery is Exa-only (corpus-first). The legacy per-org
  // Firecrawl/Serper search path has been removed.
  if (!cfg.EXA_API_KEY)
    return res.status(400).json({ error: "EXA_API_KEY is required for article discovery." });

  // Generate a stable run ID: hex-encoded seconds + random suffix.
  const runId = Math.floor(Date.now() / 1000).toString(16) + "-" + crypto.randomBytes(8).toString("hex");
  runStore.set(runId, { status: "running" });

  const controller = new AbortController();
  runControllers.set(runId, controller);
  (cfg as { signal?: AbortSignal }).signal = controller.signal;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  req.setTimeout(0);
  req.socket?.setTimeout(0);

  let clientDisconnected = false;
  res.on("error", () => { clientDisconnected = true; });
  req.on("error", () => { clientDisconnected = true; });
  res.on("close", () => { clientDisconnected = true; });

  const send = (type: string, data: unknown) => {
    if (clientDisconnected || res.writableEnded) return;
    try {
      res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      clientDisconnected = true;
    }
  };

  // Send runId immediately so the frontend can start polling if the SSE
  // connection gets killed by the 5-min infrastructure proxy timeout.
  send("runId", { runId });

  // Heartbeat every 15s to keep intermediate proxies from dropping idle connections.
  const heartbeat = setInterval(() => {
    if (clientDisconnected || res.writableEnded) { clearInterval(heartbeat); return; }
    try { res.write(`: ping\n\n`); } catch { clientDisconnected = true; }
  }, 15000);

  const cb = (msg: string, level = "") => {
    send("log", { msg, level });
    process.stdout.write(msg + "\n");
  };

  try {
    // The generating account is "the client" for a manual run — look up its
    // email (captured at signup) so it receives the client-cost email.
    let clientEmail: string | null = null;
    const uid = (req.user as { userId?: number } | undefined)?.userId;
    if (uid != null) {
      try {
        const [u] = await db
          .select({ email: usersTable.email })
          .from(usersTable)
          .where(eq(usersTable.id, uid))
          .limit(1);
        clientEmail = u?.email ?? null;
      } catch (e) {
        console.error("client email lookup failed:", e);
      }
    }

    if (allScopes) {
      // The long report goes through the same checks as any report (rules + independent review), is stored in the Reports tab and
      // delivered like any report; the Interactive dataset is published only after it passed.
      const r = await runAllScopes(cfg, cb, {
        publish: publishInteractiveWithMonthly,
        // One-time authorised Interactive publication for the missing week.
        // The standalone Interactive report remains available without the long-report audit.
        ...(cfg.DATE_FROM === "2026-11-30" && cfg.DATE_TO === "2026-12-06" && cfg.ORGS.length === 23
          ? {}
          : { report: (resumeCheckpoint: unknown, scopeAeo: unknown) =>
              generateAndDeliverReport({
                cfg: { ...cfg, SCOPE_KEYWORDS: [], AEO_QUERIES: [], resumeCheckpoint, SCOPE_AEO: scopeAeo } as typeof cfg,
                cb,
                generatedByUsername: (req.user as { username?: string } | undefined)?.username ?? null,
                recipientEmail: clientEmail,
              }) }),
      });
      runStore.set(runId, { status: "done", htmlName: r.reportName, costInr: r.costInr, interactiveName: r.name });
      send("done", { runId, htmlName: r.reportName, costInr: r.costInr, interactiveName: r.name, posts: r.posts, articles: r.articles });
    } else {
      const { htmlName, costInr } = await generateAndDeliverReport({
        cfg,
        cb,
        generatedByUsername: (req.user as { username?: string } | undefined)?.username ?? null,
        recipientEmail: clientEmail,
        reportType,
        subjectOrg,
      });

      // Always persist result — the client may already be disconnected.
      runStore.set(runId, { status: "done", htmlName, costInr });
      send("done", { runId, htmlName, costInr });
    }
  } catch (e: unknown) {
    if ((e as { code?: string } | undefined)?.code === "CANCELLED") {
      runStore.set(runId, { status: "cancelled" });
      send("cancelled", { runId });
    } else {
      const msg = (e as Error).message;
      runStore.set(runId, { status: "error", msg });
      send("error", { msg });
      console.error("Pipeline error:", e);
    }
  } finally {
    clearInterval(heartbeat);
    runControllers.delete(runId);
  }

  if (!clientDisconnected && !res.writableEnded) res.end();
  return res;
});

router.get("/frameworks", requireAuth, (_req: Request, res: Response) => {
  res.json({ frameworks: listFrameworks() });
});

// Saved collected data (checkpoints) that a run can resume from, newest window first.
router.get("/checkpoints", requireAuth, async (_req: Request, res: Response) => {
  const names = new Set<string>();
  try { for (const f of fs.readdirSync(OUT_DIR)) names.add(f); } catch { /* no local files */ }
  if (isGithubConfigured()) for (const n of await listCheckpoints()) names.add(n);
  const out = [...names]
    .map((name) => ({ name, info: parseCheckpointName(name) }))
    .filter((x): x is { name: string; info: NonNullable<typeof x.info> } => !!x.info)
    .map((x) => ({ name: x.name, framework: x.info.framework, dateFrom: x.info.dateFrom, dateTo: x.info.dateTo, orgCount: x.info.orgCount }))
    .sort((a, b) => (a.dateFrom < b.dateFrom ? 1 : a.dateFrom > b.dateFrom ? -1 : 0));
  res.json({ checkpoints: out });
});

router.get("/outputs", requireAuth, async (_req: Request, res: Response) => {
  try {
    const localFiles = fs
      .readdirSync(OUT_DIR)
      .filter((f) => f.endsWith(".html"))
      .map((f) => ({
        name: f,
        size: Math.round(fs.statSync(path.join(OUT_DIR, f)).size / 1024),
        mtime: fs.statSync(path.join(OUT_DIR, f)).mtime.toISOString().slice(0, 16),
      }));

    // Most reports now live in GitHub storage (see persistReportToGithub) —
    // local disk only ever holds the sample reports plus anything mid-upload
    // or that failed to migrate. Merge both, local taking priority on a name
    // clash (shouldn't happen — a report is removed locally only once the
    // GitHub upload has already succeeded).
    const githubFiles = await listReports();
    const localNames = new Set(localFiles.map((f) => f.name));
    const files = [...localFiles, ...githubFiles.filter((f) => !localNames.has(f.name))].sort((a, b) =>
      b.mtime.localeCompare(a.mtime),
    );

    const logs = await db.select({ htmlName: reportLogsTable.htmlName, costInr: reportLogsTable.costInr }).from(reportLogsTable);
    const costMap: Record<string, string> = {};
    for (const log of logs) {
      // Rows logged under an older file name are matched to the renamed file too.
      if (log.htmlName && log.costInr) { costMap[log.htmlName] = log.costInr; costMap[currentReportName(log.htmlName)] ??= log.costInr; }
    }

    // Run-log cost first; benchmark / snapshot reports fall back to the price stored in the manifest.
    res.json(
      files.map((f) => {
        const price = (f as { priceInr?: number }).priceInr;
        return { ...f, costInr: costMap[f.name] ?? (price != null ? price.toFixed(2) : null) };
      }),
    );
  } catch {
    res.json([]);
  }
});

router.get("/download/:file", requireAuth, async (req: Request, res: Response) => {
  const fname = path.basename(String(req.params.file || "").trim());
  const fpath = path.join(OUT_DIR, fname);
  if (fs.existsSync(fpath)) return res.download(fpath, fname);

  // Not on local disk — most reports live in GitHub storage now.
  const content = await getReportContent(fname);
  if (content == null) return res.status(404).send("File not found");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${fname}"`);
  return res.send(/\.html$/i.test(fname) ? withReportTag(content) : content);
});

// ── GET /view/:file — open a report in the browser instead of downloading it ──
// ?view=client shows the Client View (no Executive Summary / Action Matrix), the same file the client is sent.
// The report is a self-contained page with its own script, so it is served in a CSP sandbox WITHOUT allow-same-origin:
// it runs with an opaque origin and cannot read this app's cookies or call its API as the signed-in user.
router.get("/view/:file", requireAuth, async (req: Request, res: Response) => {
  const fname = path.basename(String(req.params.file || "").trim());
  if (!/^[\w. \-]+\.html$/i.test(fname)) return res.status(400).send("Invalid report file");
  try {
    let html = await loadReportHtml(fname);
    if (html == null) return res.status(404).send("Report not found");
    if (String(req.query.view || "") === "client" && reportTypeOfName(fname) === "full") html = toClientView(html);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("Content-Security-Policy", "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    return res.send(html);
  } catch (e) {
    console.error("View report failed:", e);
    return res.status(500).send("Could not open the report");
  }
});

// ── POST /outputs/email — email an existing report as an attachment ─────────
// Admins may send to any address; other accounts only to their own signup
// email, so this can't be used to relay reports (or spam) to arbitrary people.
router.post("/outputs/email", requireAuth, async (req: Request, res: Response) => {
  const body = req.body || {};
  const fname = path.basename(String(body.file || "").trim());
  if (!/^[\w. \-]+\.html$/i.test(fname)) return res.status(400).json({ error: "Invalid report file" });
  const view = body.view === "restricted" ? "restricted" : "client";
  const to = String(body.to || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return res.status(400).json({ error: "Enter a valid email address" });

  try {
    const isAdmin = req.user?.role === "admin";
    if (view === "restricted" && !isAdmin) return res.status(403).json({ error: "Only admins can email the full report" });
    if (!isAdmin) {
      const [me] = await db.select({ email: usersTable.email }).from(usersTable).where(eq(usersTable.username, req.user?.username ?? ""));
      if (!me?.email || me.email.toLowerCase() !== to.toLowerCase())
        return res.status(403).json({ error: "You can only email a report to your own account address" });
    }

    const html = await loadReportHtml(fname);
    if (html == null) return res.status(404).json({ error: "Report not found" });
    // Benchmark / snapshot dashboards are already client-facing: one file for both views.
    const attachment =
      view === "client" && reportTypeOfHtml(html) === "full"
        ? { filename: fname.replace(/\.html$/i, "-client.html"), content: toClientView(html) }
        : { filename: fname, content: html };
    const ok = await sendReportFileEmail(to, { htmlName: fname, view, attachment, sentBy: req.user?.username });
    if (!ok) return res.status(502).json({ error: "Email could not be sent — check RESEND_API_KEY / EMAIL_FROM on the server" });
    return res.json({ status: "ok", to, file: attachment.filename });
  } catch (e) {
    console.error("Email report failed:", e);
    return res.status(500).json({ error: "Email failed" });
  }
});

// ── GET /outputs/orgs?file= — organisations in a stored full report ────────
router.get("/outputs/orgs", requireAuth, async (req: Request, res: Response) => {
  const fname = path.basename(String(req.query.file || "").trim());
  if (!/^[\w. \-]+\.html$/i.test(fname)) return res.status(400).json({ error: "Invalid report file" });
  try {
    if (reportTypeOfName(fname) !== "full") return res.status(400).json({ error: "Only a full report has a cohort to choose from." });
    const html = await loadReportHtml(fname);
    if (html == null) return res.status(404).json({ error: "Report not found" });
    if (reportTypeOfHtml(html) !== "full") return res.status(400).json({ error: "Only a full report has a cohort to choose from." });
    return res.json({ orgs: listReportOrgs(html), period: reportPeriod(html) });
  } catch (e) {
    console.error("List report orgs failed:", e);
    return res.status(422).json({ error: "This report's format could not be read." });
  }
});

// ── POST /outputs/derive — benchmark / snapshot from a stored full report ───
// Free: reads the report already on file, makes no API calls. The new file is
// stored next to the full report and appears in the list like any other.
router.post("/outputs/derive", requireAuth, async (req: Request, res: Response) => {
  const body = req.body || {};
  const fname = path.basename(String(body.file || "").trim());
  if (!/^[\w. \-]+\.html$/i.test(fname)) return res.status(400).json({ error: "Invalid report file" });
  const type = parseReportType(body.type);
  if (!type || type === "full") return res.status(400).json({ error: "type must be benchmark or snapshot." });
  const org = String(body.org || "").trim();
  if (!org) return res.status(400).json({ error: "Choose an organisation." });
  // Optional shorter window (snapshots): both dates or neither.
  const from = String(body.from || "").trim(), to = String(body.to || "").trim();
  if (!!from !== !!to) return res.status(400).json({ error: "Give both a start date and an end date." });
  const range = from && to ? { from, to } : undefined;

  try {
    const html = await loadReportHtml(fname);
    if (html == null) return res.status(404).json({ error: "Report not found" });
    const derived = deriveReport(html, type, org, range);
    fs.writeFileSync(path.join(OUT_DIR, derived.htmlName), derived.html);
    const priceInr = priceForType(type);
    await persistReportToGithub(derived.htmlName, undefined, () => {}, priceInr);
    return res.json({ status: "ok", htmlName: derived.htmlName, type, org: derived.org, priceInr });
  } catch (e) {
    return res.status(422).json({ error: (e as Error).message || "Could not build the report" });
  }
});

// ── DELETE /outputs/:file — remove a report (admin only) ─────────────────────
// Removes the HTML, the trend-data JSON the Trends tab reads, and the manifest
// entry, then drops the trends cache so charts update at once. Cost history in
// report_logs is deliberately kept. Built-in samples are re-seeded on boot, so
// they are refused rather than appearing to delete.
router.delete("/outputs/:file", requireAuth, async (req: Request, res: Response) => {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Only admins can delete reports" });
  const fname = path.basename(String(req.params.file || "").trim());
  if (!/^[\w. \-]+\.html$/i.test(fname)) return res.status(400).json({ error: "Invalid report file" });
  if (isSampleReport(fname))
    return res.status(409).json({ error: "This is a built-in sample report. It is restored on every restart, so it cannot be deleted." });

  try {
    const local = path.join(OUT_DIR, fname);
    const hadLocal = fs.existsSync(local);
    if (hadLocal) fs.rmSync(local, { force: true });

    const stored = await deleteReport(fname);
    if (stored.html === "failed") {
      return res.status(502).json({ error: "Could not delete the report from storage — nothing else was removed. Try again." });
    }
    if (stored.html === "missing" && !hadLocal) return res.status(404).json({ error: "Report not found" });

    trendsCache = null;
    logger.info({ file: fname, by: req.user?.username, stored }, "Report deleted");
    return res.json({ status: "ok", file: fname, trendData: stored.data, manifest: stored.manifest });
  } catch (e) {
    logger.error({ err: e, file: fname }, "Delete report failed");
    return res.status(500).json({ error: "Delete failed" });
  }
});

// ── GET /trends — per-org SoV history for the Trends tab ─────────────────────
// One JSON file per report, uploaded alongside its HTML (see
// persistReportToGithub). Listing the directory + fetching each file is a
// GitHub API call per report — fine at today's volume, so it's kept simple
// with a short cache rather than a second manifest to keep in sync.
let trendsCache: { at: number; reports: ReportTrendSummary[] } | null = null;
const TRENDS_CACHE_MS = 60_000;

router.get("/trends", requireAuth, async (_req: Request, res: Response) => {
  try {
    if (trendsCache && Date.now() - trendsCache.at < TRENDS_CACHE_MS) {
      return res.json({ reports: trendsCache.reports });
    }

    const names = await listReportDataFiles();
    // Only FULL reports are trend points: a snapshot or benchmark is a one-organisation view of a report that is already
    // plotted (two "Aug 2026" points were the Chintan snapshot and benchmark of one August report).
    const parsed = await Promise.all(
      names
        .filter((name) => reportTypeOfName(name.replace(/\.json$/i, ".html")) === "full")
        .map(async (name) => {
          const raw = await getReportContent(name);
          if (!raw) return null;
          try {
            return { ...(JSON.parse(raw) as ReportTrendSummary), file: name };
          } catch {
            return null;
          }
        }),
    );
    // Read the stored datasets once. Prefer a published weekly dataset when one
    // exists; otherwise recover complete weeks from dated multiweek records.
    type InteractiveDataset = { dateFrom: string; dateTo: string };
    const datasets = (await Promise.all(
      ((await getInteractiveIndex()) as { name?: string }[]).map(async (e) => {
        if (!e.name || !/^All-Scope-/i.test(e.name)) return null;
        try {
          const body = await getInteractiveDataset(e.name);
          if (!body) return null;
          return { name: e.name, dataset: JSON.parse(body) as InteractiveDataset };
        } catch { return null; }
      }),
    )).filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    const periodKey = (d: InteractiveDataset) => `${d.dateFrom}|${d.dateTo}`;
    const publishedPeriods = new Set(datasets.map(({ dataset }) => periodKey(dataset)));
    const subjects = [
      { scope: "air-quality", subject: "AQ" },
      { scope: "climate", subject: "Climt" },
      { scope: "sustainability", subject: "Sust" },
    ];
    const summarize = (dataset: unknown, name: string) => [
      trendSummaryOfDataset(dataset, name),
      ...subjects.map(({ scope, subject }) => trendSummaryOfDataset(dataset, name, scope, subject)),
    ] as ReportTrendSummary[];
    const interactive = datasets.flatMap(({ name, dataset }) => [
      ...summarize(dataset, name),
      ...weeklySlicesOfDataset(dataset)
        .filter((week) => !publishedPeriods.has(periodKey(week as InteractiveDataset)))
        .flatMap((week) => summarize(week, name)),
    ]);
    const reports = [...parsed, ...interactive]
      .filter((r): r is ReportTrendSummary => r != null)
      .sort((a, b) => a.dateFrom.localeCompare(b.dateFrom));

    trendsCache = { at: Date.now(), reports };
    return res.json({ reports });
  } catch {
    return res.json({ reports: [] });
  }
});

// ── Interactive posts: the period's social posts, each in one scope ─────────
// GET /interactive          the list (name, size, date, counts)
// GET /interactive/:name    one period's posts (the file the Interactive tab draws)
router.get("/interactive", requireAuth, async (_req: Request, res: Response) => {
  try {
    const reports = (await getInteractiveIndex()) as { mtime?: string }[];
    reports.sort((a, b) => String(b.mtime ?? "").localeCompare(String(a.mtime ?? "")));
    return res.json({ reports });
  } catch {
    return res.json({ reports: [] });
  }
});

router.get("/interactive/:name", requireAuth, async (req: Request, res: Response) => {
  const name = String(req.params.name ?? "");
  const body = await getInteractiveDataset(name);
  if (!body) return res.status(404).json({ error: "Not found" });
  try {
    const dataset = await enrichInteractiveDataset(JSON.parse(body));
    res.setHeader("Cache-Control", "private, max-age=300");
    return res.json(dataset);
  } catch { return res.status(500).json({ error: "Invalid report data" }); }
});

// The Interactive section as a stand-alone report: ?topic=full|air-quality|climate|sustainability & orgs=A|B (none = all organisations).
// GET /interactive/:name/report            opens it in the browser (sandboxed like /view)
// GET /interactive/:name/report?download=1 downloads it
// POST /interactive/email                  { name, topic, orgs[], to, note? } — emails it as an attachment
async function interactiveReport(name: string, topicIn: unknown, orgsIn: unknown) {
  const body = await getInteractiveDataset(name);
  if (!body) return null;
  let dataset: { orgs?: string[]; dateFrom?: string; dateTo?: string; report?: string | null };
  try { dataset = await enrichInteractiveDataset(JSON.parse(body)); } catch { return null; }
  const topic = (INTERACTIVE_TOPICS as readonly string[]).includes(String(topicIn)) ? (String(topicIn) as InteractiveTopic) : "full";
  const orgs = (Array.isArray(orgsIn) ? orgsIn : String(orgsIn ?? "").split("|")).map((o) => String(o)).filter(Boolean).slice(0, 60);
  // The Full report of all organisations is the long report the same run made (audited, Client View layout). Only a chosen topic
  // or organisations needs the stand-alone page built from the dataset. A dataset without a stored long report (older runs) falls back to it.
  if (topic === "full" && !orgs.length && /^All-Scope-[^/\\]+\.html$/i.test(dataset.report ?? "")) {
    const long = await loadReportHtml(dataset.report as string).catch(() => null);
    if (long) return { html: long, file: dataset.report as string, topic, orgs, dataset };
  }
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const file = `${name.replace(/\.json$/i, "")}-${topic === "full" ? "Full" : slug(topic)}${orgs.length === 1 ? `-${slug(orgs[0])}` : orgs.length > 1 ? `-${orgs.length}-selected` : ""}.html`;
  return { html: renderInteractive(dataset, { topic, orgs }), file, topic, orgs, dataset };
}

router.get("/interactive/:name/report", requireAuth, async (req: Request, res: Response) => {
  try {
    const r = await interactiveReport(String(req.params.name ?? ""), req.query.topic, req.query.orgs);
    if (!r) return res.status(404).send("Not found");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Disposition", req.query.download ? `attachment; filename="${r.file}"` : "inline");
    res.setHeader("Content-Security-Policy", "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    return res.send(r.html);
  } catch (e) {
    console.error("Interactive report failed:", e);
    return res.status(500).send("Could not build the report");
  }
});

// Same rule as /outputs/email: admins may send to any address, other accounts only to their own signup email.
router.post("/interactive/email", requireAuth, async (req: Request, res: Response) => {
  const body = req.body || {};
  const to = String(body.to || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return res.status(400).json({ error: "Enter a valid email address" });
  try {
    if (req.user?.role !== "admin") {
      const [me] = await db.select({ email: usersTable.email }).from(usersTable).where(eq(usersTable.username, req.user?.username ?? ""));
      if (!me?.email || me.email.toLowerCase() !== to.toLowerCase()) return res.status(403).json({ error: "You can only email a report to your own account address" });
    }
    const r = await interactiveReport(String(body.name ?? ""), body.topic, body.orgs);
    if (!r) return res.status(404).json({ error: "Report not found" });
    const topicLabel = r.topic === "full" ? "Full report" : r.topic === "air-quality" ? "Air quality report" : r.topic === "climate" ? "Climate report" : "Sustainability report";
    const title = `${topicLabel}${r.orgs.length ? ` · ${r.orgs.slice(0, 3).join(", ")}${r.orgs.length > 3 ? ` +${r.orgs.length - 3}` : ""}` : ""}`;
    const ok = await sendInteractiveReportEmail(to, {
      title,
      period: `${r.dataset.dateFrom} to ${r.dataset.dateTo}`,
      attachment: { filename: r.file, content: r.html },
      note: String(body.note ?? "").slice(0, 500) || undefined,
      sentBy: req.user?.username,
    });
    if (!ok) return res.status(502).json({ error: "Email could not be sent — check RESEND_API_KEY / EMAIL_FROM on the server" });
    return res.json({ status: "ok", to, file: r.file });
  } catch (e) {
    console.error("Email interactive report failed:", e);
    return res.status(500).json({ error: "Email failed" });
  }
});

export default router;
