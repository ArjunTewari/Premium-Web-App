import nodemailer from "nodemailer";
import { logger } from "./logger.js";
import type { ClientBilling } from "./auth.js";
import type { ReportApiCost } from "../pipeline/index.js";

// Keep the internal cost recipient in Railway variables, not in the public source.
const ADMIN_EMAIL = process.env.REPORT_ADMIN_EMAIL || process.env.EMAIL_USER || "";

const rupee = (n: number) =>
  "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s: string) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const FROM_NAME = "Starline Tech";
const fromAddress = () =>
  process.env.EMAIL_FROM || process.env.EMAIL_USER || "onboarding@resend.dev";

// A file attached to an email. `content` is the raw file text (HTML reports).
export interface EmailAttachment { filename: string; content: string }
interface MailOpts { to: string; subject: string; text: string; html: string; attachments?: EmailAttachment[] }

// ── Resend (HTTP API) ──────────────────────────────────────────────────────
// Preferred on Railway: outbound SMTP (25/465/587) is blocked, so nodemailer
// to smtp.gmail.com times out. Resend goes over HTTPS. Set RESEND_API_KEY.
async function sendViaResend(opts: MailOpts): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${FROM_NAME} <${fromAddress()}>`,
        to: [opts.to],
        subject: opts.subject,
        text: opts.text,
        html: opts.html,
        ...(opts.attachments?.length
          ? { attachments: opts.attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content, "utf8").toString("base64") })) }
          : {}),
      }),
      // Attachments are ~1 MB of base64, so allow more than a plain email.
      signal: AbortSignal.timeout(opts.attachments?.length ? 45000 : 15000),
    });
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { id?: string };
      logger.info({ to: opts.to, id: body.id }, "Report email sent (Resend)");
      return true;
    }
    logger.warn({ to: opts.to, status: res.status, body: await res.text().catch(() => "") }, "Resend send failed");
    return false;
  } catch (err) {
    logger.warn({ err, to: opts.to }, "Resend send errored");
    return false;
  }
}

// ── SMTP fallback (Gmail) ──────────────────────────────────────────────────
let transport: nodemailer.Transporter | null = null;
function getTransport(): nodemailer.Transporter | null {
  const user = process.env.EMAIL_USER;
  const pass = process.env.EMAIL_PASS;
  if (!user || !pass) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: process.env.EMAIL_HOST || "smtp.gmail.com",
      // 465 (implicit TLS) is more often reachable than 587 when a host filters
      // SMTP. Override with EMAIL_PORT if needed.
      port: parseInt(process.env.EMAIL_PORT || "465", 10),
      secure: (process.env.EMAIL_PORT || "465") === "465",
      auth: { user, pass },
      connectionTimeout: 15000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    });
  }
  return transport;
}

async function send(opts: MailOpts): Promise<boolean> {
  if (await sendViaResend(opts)) return true;

  const t = getTransport();
  if (!t) {
    logger.warn(
      { to: opts.to },
      "No email transport — set RESEND_API_KEY (recommended on Railway) or EMAIL_USER/EMAIL_PASS",
    );
    return false;
  }
  try {
    const { attachments, ...rest } = opts;
    const info = await t.sendMail({
      from: `"${FROM_NAME}" <${process.env.EMAIL_USER}>`,
      ...rest,
      attachments: attachments?.map((a) => ({ filename: a.filename, content: a.content, contentType: "text/html" })),
    });
    logger.info({ to: opts.to, messageId: info.messageId }, "Report email sent (SMTP)");
    return true;
  } catch (err) {
    logger.warn(
      { err: (err as Error)?.message, to: opts.to },
      "SMTP send failed (host likely blocks outbound SMTP — use RESEND_API_KEY)",
    );
    return false;
  }
}

export interface ReportEmailContext {
  orgs: string[];
  dateFrom: string;
  dateTo: string;
  htmlName: string;
  clientName?: string;
  billing: ClientBilling;
  /** Optional report file to attach (full report for admin, Client View for the client). */
  attachment?: EmailAttachment;
}

// ── Client email — what the client is billed ────────────────────────────────
export async function sendClientReportEmail(to: string, ctx: ReportEmailContext): Promise<void> {
  const { orgs, dateFrom, dateTo, billing } = ctx;
  const period = `${dateFrom} to ${dateTo}`;
  const orgList = orgs.join(", ");

  const text = [
    `Starline Tech — your report is ready`,
    ``,
    `Organisations : ${orgList}`,
    `Report period : ${period}  (${billing.months} month${billing.months !== 1 ? "s" : ""})`,
    `File          : ${ctx.htmlName}`,
    ``,
    `── Billing ─────────────────────────────────────────`,
    `  ${billing.numOrgs} org${billing.numOrgs !== 1 ? "s" : ""} × ${billing.months} month${billing.months !== 1 ? "s" : ""} × ${rupee(billing.perOrgMonthInr)} per org / month`,
    `  Amount due : ${rupee(billing.costInr)}`,
  ].join("\n");

  const html = `
<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;color:#1a2232">
  <div style="background:#0f1923;padding:18px 22px;border-radius:8px 8px 0 0">
    <h2 style="margin:0;color:#c9922a;font-size:17px">Starline Tech — Report Ready</h2>
  </div>
  <div style="border:1px solid #dde3ef;border-top:none;padding:22px;border-radius:0 0 8px 8px">
    <table style="width:100%;border-collapse:collapse;margin-bottom:18px;font-size:14px">
      <tr><td style="padding:5px 0;color:#5a6a80;width:130px">Organisations</td><td style="padding:5px 0;font-weight:600">${esc(orgList)}</td></tr>
      <tr><td style="padding:5px 0;color:#5a6a80">Report period</td><td style="padding:5px 0">${esc(period)} (${billing.months} month${billing.months !== 1 ? "s" : ""})</td></tr>
      <tr><td style="padding:5px 0;color:#5a6a80">File</td><td style="padding:5px 0">${esc(ctx.htmlName)}</td></tr>
    </table>
    <div style="background:#f0f7f2;border:1px solid #b6d9c4;border-radius:6px;padding:14px 16px">
      <div style="font-size:12px;font-weight:700;color:#1a5c30;text-transform:uppercase;letter-spacing:.8px;margin-bottom:10px">Billing Summary</div>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <tr><td style="padding:4px 0;color:#3a6a50">Organisations</td><td style="padding:4px 0;text-align:right;font-weight:600">${billing.numOrgs}</td></tr>
        <tr><td style="padding:4px 0;color:#3a6a50">Months</td><td style="padding:4px 0;text-align:right;font-weight:600">${billing.months}</td></tr>
        <tr><td style="padding:4px 0;color:#3a6a50">Rate</td><td style="padding:4px 0;text-align:right">${rupee(billing.perOrgMonthInr)} / org / month</td></tr>
        <tr style="border-top:1px solid #b6d9c4">
          <td style="padding:7px 0;font-weight:700">Amount due</td>
          <td style="padding:7px 0;text-align:right;font-weight:700;font-size:16px;color:#1a5c30">${rupee(billing.costInr)}</td>
        </tr>
      </table>
    </div>
  </div>
</div>`;

  await send({
    to,
    subject: `Starline Tech — report ready (${orgs.length} org${orgs.length !== 1 ? "s" : ""}, ${rupee(billing.costInr)})`,
    text,
    html,
    attachments: ctx.attachment ? [ctx.attachment] : undefined,
  });
}

// ── Admin email — real API cost + client billing ────────────────────────────
export async function sendAdminReportEmail(
  ctx: ReportEmailContext & { apiCost?: ReportApiCost; generatedByEmail?: string | null },
): Promise<void> {
  const { orgs, dateFrom, dateTo, billing, apiCost } = ctx;
  const period = `${dateFrom} to ${dateTo}`;
  const orgList = orgs.join(", ");

  const svc: Array<[string, number, number]> = apiCost
    ? [
        ["Claude (classify/summary)", apiCost.counts.claudeInputTokens + apiCost.counts.claudeOutputTokens, apiCost.linesUSD.claude],
        ["Claude (AEO probes)", apiCost.counts.claudeAeoCalls, apiCost.linesUSD.claudeAeo],
        ["Firecrawl searches", apiCost.counts.firecrawlSearches, apiCost.linesUSD.firecrawl],
        ["Exa corpus searches", apiCost.counts.exaSearches, apiCost.linesUSD.exa],
        ["Serper queries", apiCost.counts.serperQueries, apiCost.linesUSD.serper],
        ["APIdirect calls", apiCost.counts.apidirectCalls, apiCost.linesUSD.apidirect],
        ["Perplexity queries", apiCost.counts.perplexityCalls, apiCost.linesUSD.perplexity],
        ["OpenAI queries", apiCost.counts.openaiCalls, apiCost.linesUSD.openai],
        ["Gemini queries", apiCost.counts.geminiCalls, apiCost.linesUSD.gemini],
        ["YouTube API calls", apiCost.counts.youtubeApiCalls, apiCost.linesUSD.youtube],
      ]
    : [];

  const apiTotalUsd = apiCost?.totalUSD ?? 0;
  const apiTotalInr = apiCost?.totalINR ?? 0;
  const marginInr = Math.round((billing.costInr - apiTotalInr) * 100) / 100;

  const textRows = svc
    .map(([label, calls, usd]) => `  ${label.padEnd(28)} ${String(calls).padStart(7)}   $${usd.toFixed(4)}`)
    .join("\n");

  const text = [
    `Starline Tech — report generated`,
    ``,
    `Organisations : ${orgList}`,
    `Report period : ${period}  (${billing.months} month${billing.months !== 1 ? "s" : ""})`,
    `File          : ${ctx.htmlName}`,
    `Generated by  : ${ctx.generatedByEmail || "—"}`,
    ``,
    `── Real API cost ───────────────────────────────────`,
    `  Service                        Calls        Cost`,
    textRows || "  (no usage recorded)",
    `  ─────────────────────────────────────────────────`,
    `  Total API cost               $${apiTotalUsd.toFixed(4)}  ≈ ${rupee(apiTotalInr)}   (@ ${apiCost?.usdToInr ?? 84} INR/USD)`,
    ``,
    `── Client billing ─────────────────────────────────`,
    `  ${billing.numOrgs} org${billing.numOrgs !== 1 ? "s" : ""} × ${billing.months} month${billing.months !== 1 ? "s" : ""} × ${rupee(billing.perOrgMonthInr)}`,
    `  Client charged : ${rupee(billing.costInr)}`,
    `  Gross margin   : ${rupee(marginInr)}`,
  ].join("\n");

  const rows = svc
    .map(
      ([label, calls, usd]) =>
        `<tr><td style="padding:4px 8px;color:#5a6a80">${esc(label)}</td><td style="padding:4px 8px;text-align:center">${calls}</td><td style="padding:4px 8px;text-align:right;font-weight:600">$${usd.toFixed(4)}</td></tr>`,
    )
    .join("");

  const html = `
<div style="font-family:system-ui,sans-serif;max-width:600px;margin:0 auto;color:#1a2232">
  <div style="background:#0f1923;padding:18px 22px;border-radius:8px 8px 0 0">
    <h2 style="margin:0;color:#7ecfb3;font-size:17px">Starline Tech — Report Generated</h2>
  </div>
  <div style="border:1px solid #dde3ef;border-top:none;padding:22px;border-radius:0 0 8px 8px">
    <table style="width:100%;border-collapse:collapse;margin-bottom:18px;font-size:14px">
      <tr><td style="padding:5px 0;color:#5a6a80;width:130px">Organisations</td><td style="padding:5px 0;font-weight:600">${esc(orgList)}</td></tr>
      <tr><td style="padding:5px 0;color:#5a6a80">Period</td><td style="padding:5px 0">${esc(period)} (${billing.months} month${billing.months !== 1 ? "s" : ""})</td></tr>
      <tr><td style="padding:5px 0;color:#5a6a80">File</td><td style="padding:5px 0">${esc(ctx.htmlName)}</td></tr>
      <tr><td style="padding:5px 0;color:#5a6a80">Generated by</td><td style="padding:5px 0">${esc(ctx.generatedByEmail || "—")}</td></tr>
    </table>

    <div style="background:#f4f7fb;border-radius:6px;padding:14px 16px;margin-bottom:16px">
      <div style="font-size:12px;font-weight:700;color:#3a4a60;text-transform:uppercase;letter-spacing:.8px;margin-bottom:10px">Real API Cost</div>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr style="border-bottom:1px solid #dde3ef">
          <th style="padding:4px 8px;text-align:left;color:#5a6a80">Service</th>
          <th style="padding:4px 8px;text-align:center;color:#5a6a80">Calls / tokens</th>
          <th style="padding:4px 8px;text-align:right;color:#5a6a80">Cost (USD)</th>
        </tr></thead>
        <tbody>${rows || `<tr><td colspan="3" style="padding:6px 8px;color:#8a9aaa">No usage recorded</td></tr>`}</tbody>
        <tfoot><tr style="border-top:2px solid #dde3ef">
          <td colspan="2" style="padding:6px 8px;font-weight:700">Total API cost</td>
          <td style="padding:6px 8px;text-align:right;font-weight:700;color:#2a6a3a">$${apiTotalUsd.toFixed(4)} ≈ ${rupee(apiTotalInr)}</td>
        </tr></tfoot>
      </table>
      <div style="margin-top:8px;font-size:11px;color:#8a9aaa">Claude &amp; Serper are metered exactly; other services are counted per call at published unit rates. @ ${apiCost?.usdToInr ?? 84} INR/USD.</div>
    </div>

    <div style="background:#f0f7f2;border:1px solid #b6d9c4;border-radius:6px;padding:14px 16px">
      <div style="font-size:12px;font-weight:700;color:#1a5c30;text-transform:uppercase;letter-spacing:.8px;margin-bottom:10px">Client Billing</div>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <tr><td style="padding:4px 0;color:#3a6a50">${billing.numOrgs} org${billing.numOrgs !== 1 ? "s" : ""} × ${billing.months} month${billing.months !== 1 ? "s" : ""} × ${rupee(billing.perOrgMonthInr)}</td><td style="padding:4px 0;text-align:right;font-weight:600">${rupee(billing.costInr)}</td></tr>
        <tr style="border-top:1px solid #b6d9c4"><td style="padding:7px 0;font-weight:700">Gross margin (client − API)</td><td style="padding:7px 0;text-align:right;font-weight:700;font-size:16px;color:${marginInr >= 0 ? "#1a5c30" : "#b23a3a"}">${rupee(marginInr)}</td></tr>
      </table>
    </div>
  </div>
</div>`;

  if (!ADMIN_EMAIL) { logger.warn("Internal cost email recipient is not configured"); return; }
  await send({
    to: ADMIN_EMAIL,
    subject: `Starline Tech — report generated · API ${rupee(apiTotalInr)} · client ${rupee(billing.costInr)}`,
    text,
    html,
    attachments: ctx.attachment ? [ctx.attachment] : undefined,
  });
}

// ── Password reset — admin-triggered, since there is no self-service reset
// flow (bcrypt hashes can't be reversed, so a lost password can only be
// replaced, not recovered) ───────────────────────────────────────────────
export async function sendPasswordResetEmail(
  to: string,
  ctx: { username: string; newPassword: string },
): Promise<void> {
  const { username, newPassword } = ctx;

  const text = [
    `Starline Tech — your password was reset`,
    ``,
    `Username     : ${username}`,
    `New password : ${newPassword}`,
    ``,
    `Sign in with this password, then change it from your account menu as soon as you can.`,
  ].join("\n");

  const html = `
<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;color:#1a2232">
  <div style="background:#0f1923;padding:18px 22px;border-radius:8px 8px 0 0">
    <h2 style="margin:0;color:#c9922a;font-size:17px">Starline Tech — Password Reset</h2>
  </div>
  <div style="border:1px solid #dde3ef;border-top:none;padding:22px;border-radius:0 0 8px 8px">
    <p style="margin:0 0 14px;font-size:14px;color:#3a4a60">Your password was reset by an administrator. Sign in with the password below, then change it from your account menu as soon as you can.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <tr><td style="padding:5px 0;color:#5a6a80;width:110px">Username</td><td style="padding:5px 0;font-weight:600">${esc(username)}</td></tr>
      <tr><td style="padding:5px 0;color:#5a6a80">New password</td><td style="padding:5px 0;font-weight:700;font-family:monospace;font-size:16px;color:#0f1923">${esc(newPassword)}</td></tr>
    </table>
  </div>
</div>`;

  await send({
    to,
    subject: "Starline Tech — your password was reset",
    text,
    html,
  });
}

// ── Ad-hoc: email an existing report file (Reports tab "Email" button) ─────
// Returns whether a transport actually accepted it, so the caller can tell the
// user instead of reporting success on a silent failure.
export async function sendReportFileEmail(
  to: string,
  opts: { htmlName: string; view: "client" | "restricted"; attachment: EmailAttachment; sentBy?: string },
): Promise<boolean> {
  const label = opts.view === "client" ? "Client View" : "full (restricted) report";
  const text = [
    "Starline Tech — report attached",
    "",
    `File : ${opts.attachment.filename}`,
    `Type : ${label}`,
    opts.sentBy ? `Sent by : ${opts.sentBy}` : "",
    "",
    "Open the attached HTML file in any browser.",
  ].filter((l, i, arr) => l !== "" || arr[i - 1] !== "").join("\n");
  const html = `
<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;color:#1a2232">
  <div style="background:#0f1923;padding:18px 22px;border-radius:8px 8px 0 0">
    <h2 style="margin:0;color:#c9922a;font-size:17px">Starline Tech — Report attached</h2>
  </div>
  <div style="border:1px solid #dde3ef;border-top:none;padding:22px;border-radius:0 0 8px 8px;font-size:14px">
    <p style="margin:0 0 10px">The <strong>${esc(label)}</strong> is attached: <code>${esc(opts.attachment.filename)}</code></p>
    <p style="margin:0;color:#5a6a80">Open the attached HTML file in any browser.</p>
  </div>
</div>`;
  return send({
    to,
    subject: `Starline Tech — ${opts.htmlName.replace(/\.html$/i, "")} (${label})`,
    text,
    html,
    attachments: [opts.attachment],
  });
}

export async function sendInteractiveReportEmail(
  to: string,
  opts: { title: string; period: string; attachment: EmailAttachment; note?: string; sentBy?: string },
): Promise<boolean> {
  const text = [
    "Starline Tech — report attached",
    "",
    `Report : ${opts.title}`,
    `Period : ${opts.period}`,
    opts.note ? `Note   : ${opts.note}` : "",
    opts.sentBy ? `Sent by : ${opts.sentBy}` : "",
    "",
    "Open the attached HTML file in any browser.",
  ].filter((l, i, arr) => l !== "" || arr[i - 1] !== "").join("\n");
  const html = `
<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;color:#1a2232">
  <div style="background:#0f1923;padding:18px 22px;border-radius:8px 8px 0 0">
    <h2 style="margin:0;color:#c9922a;font-size:17px">Starline Tech — Report attached</h2>
  </div>
  <div style="border:1px solid #dde3ef;border-top:none;padding:22px;border-radius:0 0 8px 8px;font-size:14px">
    <p style="margin:0 0 6px"><strong>${esc(opts.title)}</strong></p>
    <p style="margin:0 0 10px;color:#5a6a80">${esc(opts.period)}</p>
    ${opts.note ? `<p style="margin:0 0 10px">${esc(opts.note)}</p>` : ""}
    <p style="margin:0;color:#5a6a80">The report is attached as <code>${esc(opts.attachment.filename)}</code>. Open it in any browser.</p>
  </div>
</div>`;
  return send({ to, subject: `Starline Tech — ${opts.title} (${opts.period})`, text, html, attachments: [opts.attachment] });
}
