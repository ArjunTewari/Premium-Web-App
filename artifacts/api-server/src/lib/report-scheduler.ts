import path from "node:path";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db, reportSchedulesTable, orgHandlesTable, type ReportSchedule } from "@workspace/db";
import { logger } from "./logger.js";
import { generateAndDeliverReport } from "./generate-report.js";
import { CODEX_VIA_CLI, preflight } from "./preflight.js";
import { runAllScopes, type RunConfig } from "../pipeline/index.js";
import { isConfigured as isGithubConfigured } from "./report-storage.js";
import { publishInteractiveWithMonthly, publishMonthlyInteractiveIfReady } from "./monthly-interactive.js";
import { CURRENT_REPORT_ORGS, LEGACY_REPORT_ORGS, sameCohort } from "./report-cohort.js";

// Fires each active schedule at most once per (IST) Monday, generating the
// report for the week that just ended: last Monday 00:00 -> yesterday
// (Sunday) 23:59, IST. Runs as a plain in-process interval — the app is a
// single long-running Railway service, so no external cron infra is needed.
//
// A schedule's own runHourIst/runMinuteIst controls what time Monday morning
// it fires; comparing against `lastRunAt`'s IST date (not just "did it run
// this tick") is what keeps it from firing more than once even though the
// checker itself ticks every few minutes.

const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const OUT_DIR = path.join(process.cwd(), "outputs");

function istParts(d: Date): { weekday: string; dateKey: string; hour: number; minute: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value])) as Record<string, string>;
  // hour12:false renders midnight as "24" in some ICU builds — normalize.
  const hour = parseInt(parts.hour, 10) % 24;
  return {
    weekday: parts.weekday,
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    hour,
    minute: parseInt(parts.minute, 10),
  };
}

/** The most recently completed Mon->Sun window, given this Monday's IST date key. */
function lastWeekWindow(mondayDateKey: string): { from: string; to: string } {
  const monday = new Date(`${mondayDateKey}T00:00:00Z`);
  const to = new Date(monday);
  to.setUTCDate(to.getUTCDate() - 1); // Sunday just passed
  const from = new Date(monday);
  from.setUTCDate(from.getUTCDate() - 7); // the Monday before that
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { from: iso(from), to: iso(to) };
}

async function fireSchedule(schedule: ReportSchedule, mondayDateKey: string): Promise<void> {
  const { from, to } = lastWeekWindow(mondayDateKey);

  const ytHandles: Record<string, string> = {};
  const twHandles: Record<string, string> = {};
  const igHandles: Record<string, string> = {};
  const liHandles: Record<string, string> = {};
  try {
    const rows = await db.select().from(orgHandlesTable);
    for (const r of rows) {
      if (r.youtube) ytHandles[r.org] = r.youtube;
      if (r.twitter) twHandles[r.org] = r.twitter;
      if (r.instagram) igHandles[r.org] = r.instagram;
      if (r.linkedin) liHandles[r.org] = r.linkedin;
    }
  } catch (err) {
    logger.warn({ err, scheduleId: schedule.id }, "report-scheduler: failed to load org handles");
  }

  const cfg: RunConfig = {
    ORGS: schedule.orgs,
    DATE_FROM: from,
    DATE_TO: to,
    CLIENT_NAME: schedule.clientName,
    FRAMEWORK: "all",
    SCOPE_KEYWORDS: [],
    AEO_QUERIES: [],
    SERPER_KEY: process.env.SERPER_KEY || "",
    CLAUDE_KEY: CODEX_VIA_CLI,
    OPENAI_KEY: "",
    PERPLEXITY_KEY: "",
    GEMINI_KEY: "",
    EXA_API_KEY: process.env.EXA_API_KEY || "",
    YOUTUBE_KEY: process.env.YOUTUBE_KEY || "",
    APIDIRECT_KEY: process.env.APIDIRECT_KEY || "",
    ORG_YT_HANDLES: ytHandles,
    ORG_TW_HANDLES: twHandles,
    ORG_IG_HANDLES: igHandles,
    ORG_LI_HANDLES: liHandles,
    X_BEARER_TOKEN: process.env.X_BEARER_TOKEN || "",
    META_ACCESS_TOKEN: process.env.META_ACCESS_TOKEN || "",
    IG_BUSINESS_ACCOUNT_ID: process.env.IG_BUSINESS_ACCOUNT_ID || "",
    outDir: OUT_DIR,
  };

  const cb = (msg: string, level?: string) => {
    logger.info({ scheduleId: schedule.id, label: schedule.label, level }, msg.trim());
  };

  logger.info({ scheduleId: schedule.id, label: schedule.label, from, to }, "report-scheduler: firing");

  try {
    if (!isGithubConfigured()) throw new Error("Reports storage is not configured for Interactive publishing.");
    if (!cfg.APIDIRECT_KEY || !cfg.EXA_API_KEY) throw new Error("APIDIRECT_KEY and EXA_API_KEY are needed for an All-Scope run.");
    const checks = await preflight(cfg);
    for (const warning of checks.warnings) cb(`PRE-RUN CHECK: ${warning}`, "warn");
    if (checks.fatal.length) throw new Error(`Pre-run check failed: ${checks.fatal.join(" | ")}`);
    const result = await runAllScopes(cfg, cb, {
      publish: publishInteractiveWithMonthly,
      report: (resumeCheckpoint, scopeAeo) => generateAndDeliverReport({
        cfg: { ...cfg, FRAMEWORK: "all", SCOPE_KEYWORDS: [], AEO_QUERIES: [], resumeCheckpoint, SCOPE_AEO: scopeAeo },
        cb,
        generatedByUsername: `schedule:${schedule.label}`,
        recipientEmail: schedule.recipientEmail || null,
      }),
    });
    await db
      .update(reportSchedulesTable)
      .set({ lastRunAt: new Date(), lastRunStatus: `done:${result.reportName}` })
      .where(eq(reportSchedulesTable.id, schedule.id));
    logger.info({ scheduleId: schedule.id, htmlName: result.reportName, interactiveName: result.name }, "report-scheduler: completed");
  } catch (err) {
    await db
      .update(reportSchedulesTable)
      .set({ lastRunAt: new Date(), lastRunStatus: `error:${(err as Error).message}`.slice(0, 500) })
      .where(eq(reportSchedulesTable.id, schedule.id))
      .catch(() => {});
    logger.error({ err, scheduleId: schedule.id }, "report-scheduler: failed");
  }
}

// Retire the specific legacy Monday schedule and replace it once with the current cohort.
// The row lock makes the migration safe across restarts and multiple replicas.
async function retireLegacySchedule(): Promise<void> {
  await db.transaction(async (tx) => {
    const [legacy] = await tx.select().from(reportSchedulesTable)
      .where(eq(reportSchedulesTable.id, 1)).for("update");
    if (!legacy?.active || !sameCohort(legacy.orgs, LEGACY_REPORT_ORGS)) return;
    const active = await tx.select().from(reportSchedulesTable).where(eq(reportSchedulesTable.active, true));
    const replacement = active.find((s) => s.id !== legacy.id && s.clientName === legacy.clientName &&
      sameCohort(s.orgs, CURRENT_REPORT_ORGS));
    if (!replacement) {
      await tx.insert(reportSchedulesTable).values({
        label: legacy.label + " (23 organisations)", orgs: CURRENT_REPORT_ORGS,
        clientName: legacy.clientName, scopeKeywords: legacy.scopeKeywords,
        recipientEmail: legacy.recipientEmail, runHourIst: legacy.runHourIst,
        runMinuteIst: legacy.runMinuteIst, active: true, createdBy: legacy.createdBy,
        lastRunAt: legacy.lastRunAt, lastRunStatus: "Migrated from schedule " + legacy.id,
      });
    }
    await tx.update(reportSchedulesTable).set({ active: false, lastRunStatus: "Retired: replaced by 23-organisation schedule" })
      .where(eq(reportSchedulesTable.id, legacy.id));
    logger.info({ retiredId: legacy.id, reusedReplacement: !!replacement }, "report-scheduler: retired legacy 21-organisation schedule");
  });
}

let initialRollupChecked = false;
async function claimMondayRun(id: number, dateKey: string): Promise<boolean> {
  const start = new Date(dateKey + "T00:00:00+05:30");
  const claimed = await db.update(reportSchedulesTable)
    .set({ lastRunAt: new Date(), lastRunStatus: "running" })
    .where(and(eq(reportSchedulesTable.id, id), eq(reportSchedulesTable.active, true),
      or(isNull(reportSchedulesTable.lastRunAt), lt(reportSchedulesTable.lastRunAt, start))))
    .returning({ id: reportSchedulesTable.id });
  return claimed.length > 0;
}

async function tick(): Promise<void> {
  try { await retireLegacySchedule(); }
  catch (err) { logger.error({ err }, "report-scheduler: legacy migration failed"); }
  if (!initialRollupChecked) {
    try { await publishMonthlyInteractiveIfReady(); initialRollupChecked = true; }
    catch (err) { logger.warn({ err }, "monthly-interactive: startup rollup failed"); }
  }
  let schedules: ReportSchedule[];
  try {
    schedules = await db.select().from(reportSchedulesTable).where(eq(reportSchedulesTable.active, true));
  } catch (err) {
    logger.warn({ err }, "report-scheduler: failed to load schedules");
    return;
  }
  if (!schedules.length) return;

  const now = istParts(new Date());
  if (now.weekday !== "Mon") return;
  const nowMinuteOfDay = now.hour * 60 + now.minute;

  for (const schedule of schedules) {
    const dueMinuteOfDay = schedule.runHourIst * 60 + schedule.runMinuteIst;
    if (nowMinuteOfDay < dueMinuteOfDay || nowMinuteOfDay >= dueMinuteOfDay + 5) continue;

    const lastRunKey = schedule.lastRunAt ? istParts(schedule.lastRunAt).dateKey : null;
    if (lastRunKey === now.dateKey) continue; // already fired this Monday

    // Never run the retired cohort even if the migration could not be applied.
    if (schedule.id === 1 && sameCohort(schedule.orgs, LEGACY_REPORT_ORGS)) continue;
    if (!(await claimMondayRun(schedule.id, now.dateKey))) continue;
    fireSchedule(schedule, now.dateKey).catch((err) =>
      logger.error({ err, scheduleId: schedule.id }, "report-scheduler: unhandled error"),
    );
  }
}

export function startReportScheduler(): void {
  setInterval(() => {
    tick().catch((err) => logger.error({ err }, "report-scheduler: tick failed"));
  }, CHECK_INTERVAL_MS);
  // One check shortly after boot too, in case a restart landed mid-window.
  setTimeout(() => {
    tick().catch((err) => logger.error({ err }, "report-scheduler: initial tick failed"));
  }, 30_000);
  logger.info("report-scheduler: started (checks every 5 min, fires Mondays IST)");
}
