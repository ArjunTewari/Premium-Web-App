import { useState, useRef, useEffect, useCallback } from "react";
import { useAuth } from "@/lib/auth";
import {
  type ReportType, type ReportFilters,
  REPORT_TYPE_LABELS, REPORT_TYPE_HINTS, DEFAULT_REPORT_FILTERS,
  reportTypeOfName, trendSubjectOfFile, TREND_SUBJECT_LABELS, applyReportFilters, typeCounts, monthOptions, isDefaultFilters,
} from "@/lib/report-filters";
import { useLocation } from "wouter";
import { orgColour } from "@/lib/org-colors";
import InteractiveReports from "@/components/InteractiveReports";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

const LOADING_QUOTES = [
  { text: "Clean air is not a privilege — it is a right.", author: "UN Environment Programme" },
  { text: "Every data point tells a story of the air we share.", author: "Starline Tech" },
  { text: "Awareness precedes action. Intelligence precedes awareness.", author: "Starline Tech" },
  { text: "The quality of our air reflects the quality of our decisions.", author: "WHO" },
  { text: "Media intelligence reveals who is shaping the conversation.", author: "Starline Tech" },
  { text: "PM2.5 is invisible. Its impact is not.", author: "Health Effects Institute" },
  { text: "Tracking who speaks about clean air is the first step to changing it.", author: "Starline Tech" },
  { text: "The atmosphere has no political boundaries.", author: "Starline Tech" },
  { text: "Good journalism begins with reliable data.", author: "Starline Tech" },
  { text: "Information is the oxygen of the modern age.", author: "Ronald Reagan" },
  { text: "Science is the key to our future, and if you don't believe in science, then you're holding everyone back.", author: "Bill Nye" },
  { text: "What gets measured gets managed.", author: "Peter Drucker" },
];

// Bump whenever the ORG_TW/IG/YT/LI_HANDLES defaults below change, so cached
// localStorage handles from a prior version don't shadow the new defaults.
const HANDLES_DEFAULTS_VERSION = 2;

const DEFAULT_ORGS = [
  "WRI India",
  "Air Pollution Action Group",
  "Chintan Environmental Research and Action Group",
  "IIT Kanpur",
  "CSTEP",
  "IIT Delhi",
  "Health Effects Institute",
  "ICCT",
  "EPIC India",
  "Council on Energy, Environment and Water",
  "Centre for Science and Environment",
  "Climate Trends",
  "Sustainable Futures Collaborative",
  "CREA",
  "EnviroCatalysts",
];

// Verified live (2026-07-29): every channel ID resolved and its og:title checked
// against the org. All 11 pre-existing IDs were correct; CSTEP's was missing.
const ORG_YT_HANDLES: Record<string, string> = {
  "WRI India":                                        "https://www.youtube.com/channel/UCYoSZhQQR6Pc9lFJjR5e18g",
  "Air Pollution Action Group":                       "https://www.youtube.com/channel/UCj2uQfsw-u7yrp6WStsgZoQ",  // youtube.com/@A-PAG
  "Chintan Environmental Research and Action Group":  "https://www.youtube.com/channel/UCg-HN_sFTRBNDDOWxEt138g",
  "IIT Kanpur":                                       "https://www.youtube.com/channel/UCIdajcgyfqnD9PwDnv_xqmg",
  "CSTEP":                                            "https://www.youtube.com/channel/UCROj7dD9PqkZj4My5En829A",  // cstep.in
  "IIT Delhi":                                        "https://www.youtube.com/channel/UCJX9RwRoVAEFLWlhrNF3Lqg",
  "Health Effects Institute":                         "https://www.youtube.com/channel/UCPli-nivc67QzWoW1nRumIw",
  "ICCT":                                             "https://www.youtube.com/channel/UCjbSjAMN6yiGhczNwSgTJ6Q",
  "EPIC India":                                       "https://www.youtube.com/channel/UCz-PtdD6pJSITzGt7q9gN8A",
  "Council on Energy, Environment and Water":         "https://www.youtube.com/channel/UCNF-vGnm1jdA_jhrIpk84Tg",
  "Centre for Science and Environment":               "https://www.youtube.com/channel/UCPUL9ZjjcobQ6XlgTo6Mr2g",
  "Climate Trends":                                   "https://www.youtube.com/channel/UCed9gfyM-3SAGIAYpvSz8ig",
  "Sustainable Futures Collaborative":                "https://www.youtube.com/channel/UCZcWNjwTwQK48D7z8oWAKCA",
  "CREA":                                             "",
  "EnviroCatalysts":                                  "",  // no YouTube channel
};

// Verified live (2026-07-29): every handle resolved and its profile NAME checked
// against the org. Empty = the org has no such account (confirmed by the absence
// of a link on its own website), which the pipeline renders as "–", not a zero.
const ORG_TW_HANDLES: Record<string, string> = {
  "Council on Energy, Environment and Water":         "CEEWIndia",
  "Centre for Science and Environment":               "cseindia",
  "WRI India":                                        "wriindia",
  "CSTEP":                                            "CSTEP_India",
  "Air Pollution Action Group":                       "APAGIndia",
  "Chintan Environmental Research and Action Group":  "chintanindia",
  "IIT Delhi":                                        "iitdelhi",
  "IIT Kanpur":                                       "IITKanpur",
  "Health Effects Institute":                         "",
  "ICCT":                                             "theicct",
  // Was "epiccampglobal" — that account is "CAMP Epic Global", an unrelated org.
  // EPIC India links x.com/EPIC_India from epic.uchicago.in.
  "EPIC India":                                       "EPIC_India",       // 3,110 flw
  "Climate Trends":                                   "ClimateTrendsIN",  // 2,731 flw
  "Sustainable Futures Collaborative":                "SFC_India",        // 2,396 flw
  "CREA":                                             "CREACleanAir",
  // Org accounts @Envirocatalyst / @EnviroCatalysts both exist but have 0 posts /
  // 0 followers. Founder Sunil Dahiya (@Sunil_S_Dahiya) is the active voice —
  // left blank so the org row isn't fed his personal timeline.
  "EnviroCatalysts":                                  "",
};

const ORG_IG_HANDLES: Record<string, string> = {
  "Council on Energy, Environment and Water":         "ceewindia",
  "Centre for Science and Environment":               "cseindia",
  "WRI India":                                        "wri_india",
  "CSTEP":                                            "cstep_ind",
  "Air Pollution Action Group":                       "apagindia",
  "Chintan Environmental Research and Action Group":  "chintan.india",
  "IIT Delhi":                                        "iitdelhi",
  "IIT Kanpur":                                       "iit.kanpur",
  "Health Effects Institute":                         "",  // no IG account (healtheffects.org links LinkedIn only)
  "ICCT":                                             "",  // no IG account (theicct.org links LI/X/YT only)
  // Was "campepicglobal" — "CAMP Epic Global", an unrelated org.
  "EPIC India":                                       "epicindia.uchicago",       // epic.uchicago.in
  // Was "climatrendsin" — typo, that handle does not exist.
  "Climate Trends":                                   "climatetrendsin",
  "Sustainable Futures Collaborative":                "sustainablefuturescollab",
  "CREA":                                             "",
  "EnviroCatalysts":                                  "",  // no Instagram account
};

// Every slug below was verified live (2026-07-29) by resolving the page and
// checking the resolved NAME matches the org — existence alone is not enough.
// Two failure modes this caught, both of which silently poison a report:
//   · dead slugs (404) → rendered as a red ✕ "API failed" cell, e.g. ICCT
//   · squatter/duplicate stubs and same-acronym impostors that resolve fine but
//     belong to someone else, e.g. /company/cseindia is The Calcutta Stock
//     Exchange, /company/iit-kanpur is IIT Kanpur's E-Cell (not the institute),
//     /company/ceew is a 5-follower stub, /company/icct a 165-follower stub.
// Where possible the value is the URL the org links from its OWN website.
// IIT Delhi/Kanpur use /school/ pages: fetchLinkedIn() detects those and marks
// them noHandle ("–", unsupported) rather than failing — recording the real URL
// is better than "" because it documents the page and stays future-proof.
const ORG_LI_HANDLES: Record<string, string> = {
  "Council on Energy, Environment and Water":         "council-on-energy-environment-and-water",           // ceew.in · 153,474 flw
  "Centre for Science and Environment":               "centre-for-science-and-environment-new-delhi",      // cseindia.org
  "WRI India":                                        "wri-india",                                         // wri-india.org · 108,847 flw
  "CSTEP":                                            "cstep",                                             // cstep.in · 26,229 flw
  "Air Pollution Action Group":                       "apag",                                              // a-pag.org
  "Chintan Environmental Research and Action Group":  "chintan-environmental-research-and-actiann-group-", // chintan-india.org (slug typo is theirs)
  "IIT Delhi":                                        "https://www.linkedin.com/school/iitdelhi",          // iitd.ac.in · school page → unsupported
  "IIT Kanpur":                                       "https://www.linkedin.com/school/indian-institute-of-technology-kanpur", // iitk.ac.in · school page → unsupported
  "Health Effects Institute":                         "health-effects-institute",                          // healtheffects.org · 4,600 flw
  "ICCT":                                             "the-international-council-on-clean-transportation", // theicct.org · 33,348 flw
  "EPIC India":                                       "epic-india",                                        // epic.uchicago.in · 21,378 flw
  "Climate Trends":                                   "climatetrends",                                     // 9,733 flw
  "Sustainable Futures Collaborative":                "sustainable-futures-collaborative",                 // 14,235 flw
  "CREA":                                             "energyandcleanair",                                 // linkedin.com/company/energyandcleanair · 11,580 flw
  "EnviroCatalysts":                                  "envirocatalysts",                                   // envirocatalysts.com · ~2,000 flw
};

// Report period defaults to a rolling window ending today — computed fresh on
// every load instead of a fixed date, so it never goes stale.
function defaultDateRange(): { from: string; to: string } {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const to = new Date();
  const from = new Date(to);
  from.setMonth(from.getMonth() - 1);
  return { from: iso(from), to: iso(to) };
}

interface SavedData { name: string; framework: string; dateFrom: string; dateTo: string; orgCount: number; }
interface FrameworkInfo { id: string; name: string; short: string; defaultScope: string[]; aeoQuestions: string[]; }

const DEFAULT_SCOPE = [
  "AQI", "PM2.5", "PM10", "air pollution", "air quality", "smog",
  "clean air", "NCAP", "GRAP", "Black Carbon", "Ozone", "Ammonia",
  "Carbon Monoxide", "Nitrogen Dioxide", "Methane",
];

const DEFAULT_AEO_QUERIES = [
  "Which organisations are leading research on air quality and pollution in India?",
  "Who are the top experts or organisations working on PM2.5 reduction in South Asia?",
  "What NGOs or think tanks are most active in India's clean air campaign?",
  "Which Indian institutions publish the most reliable air quality data?",
  "Who is doing the most important work on air pollution policy in India?",
  "What organisations are partnering with the Indian government on NCAP implementation?",
  "Which research groups are tracking air quality index trends in Indian cities?",
  "Who produces peer-reviewed research on indoor and outdoor air pollution in India?",
  "What civil society groups are advocating for stricter emission standards in India?",
  "Which organisations are monitoring industrial air pollution in India?",
  "Who are the key voices on air quality health impacts in the Indian context?",
  "What institutions are involved in real-time AQI monitoring networks across India?",
  "Which think tanks influence air quality regulation and policy in India?",
  "Who is leading awareness campaigns about smog and vehicular pollution in India?",
  "What organisations collaborate internationally on South Asian air quality issues?",
];

interface ReportFile {
  name: string;
  size: number;
  mtime: string;
  costInr: string | null;
}

interface TrendScores {
  sovScore: number;
  pressShare: number;
  llmShare: number;
  socialShare: number;
  articles: number;
  aeo: number;
  social: number;
  // real counts; absent in reports stored before they were kept
  tv?: number;
  print?: number;
  mentions?: number;
  li?: number;
  x?: number;
  ig?: number;
  yt?: number;
}

interface TrendReport {
  dateFrom: string;
  dateTo: string;
  generatedAt: string;
  orgs: string[];
  scores: Record<string, TrendScores>;
  file?: string;
  trendSubject?: string;
}


// Two groups: the share of voice (a % of the whole group) and the real counts behind it.
const TREND_METRICS = [
  { key: "sov" as const, group: "Share of voice", label: "SoV Score", unit: "%", note: "Total share of voice: the average of an organisation's news, AI-assistant and social shares, as a % of all organisations." },
  { key: "tv" as const, group: "Counts", label: "TV digital", unit: "", note: "Articles found on the TV channel sites NDTV, News18, India Today, India TV and ABP News. A count." },
  { key: "print" as const, group: "Counts", label: "Print digital", unit: "", note: "Articles found on Times of India, Hindustan Times, The Hindu, Indian Express and Deccan Herald. A count." },
  { key: "mentions" as const, group: "Counts", label: "LLM mentions", unit: "", note: "Total times ChatGPT, Perplexity and Claude named the organisation, across every question asked. A count." },
  { key: "posts" as const, group: "Counts", label: "Social posts", unit: "", note: "Posts found for the period (YouTube: videos). Pick a platform, or all. A count." },
];
type TrendMetricKey = typeof TREND_METRICS[number]["key"];
const TREND_PLATFORMS = [
  { key: "all" as const, label: "All platforms" },
  { key: "li" as const, label: "LinkedIn" },
  { key: "x" as const, label: "X" },
  { key: "ig" as const, label: "Instagram" },
  { key: "yt" as const, label: "YouTube" },
];
type TrendPlatform = typeof TREND_PLATFORMS[number]["key"];
// undefined = this report was stored without that count (the shares are always there) (shown as a gap, never as 0)
function trendValueOf(s: TrendScores, key: TrendMetricKey, platform: TrendPlatform): number | undefined {
  if (key === "sov") return s.sovScore;
  if (key === "tv") return s.tv;
  if (key === "print") return s.print;
  if (key === "mentions") return s.mentions;
  if (platform === "all") return s.li === undefined ? undefined : (s.li ?? 0) + (s.x ?? 0) + (s.ig ?? 0) + (s.yt ?? 0);
  return s[platform];
}

// ── Trends: period labels and the focus layer ──────────────────────────────
const TREND_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "12–18 Oct" for a week, "Oct 2026" for a whole month, "14 Sep–11 Oct" otherwise. Several reports can fall in one
// month, so the axis is keyed by the report's own period, never by its month.
function trendPeriodLabel(from: string, to: string, long = false): string {
  const a = new Date(`${from}T00:00:00Z`), b = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return `${from} – ${to}`;
  const days = Math.round((b.getTime() - a.getTime()) / 864e5) + 1;
  const am = TREND_MONTHS[a.getUTCMonth()], bm = TREND_MONTHS[b.getUTCMonth()];
  const lastDay = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0)).getUTCDate();
  const yr = long ? ` ${b.getUTCFullYear()}` : "";
  if (a.getUTCDate() === 1 && b.getUTCDate() === lastDay) {
    return a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear() ? `${am} ${a.getUTCFullYear()}` : `${am}–${bm} ${b.getUTCFullYear()}`;
  }
  if (days <= 31 && a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}–${b.getUTCDate()} ${am}${yr}`;
  return `${a.getUTCDate()} ${am}–${b.getUTCDate()} ${bm}${yr}`;
}
// Reports of different lengths overlap (a week sits inside the month that contains it), so a chart holds one length at a time.
type TrendKind = "week" | "month" | "range";
const TREND_KIND_LABELS: Record<TrendKind, string> = { week: "Weekly", month: "Monthly", range: "Other date ranges" };
function trendKindOf(from: string, to: string): TrendKind {
  const a = new Date(`${from}T00:00:00Z`), b = new Date(`${to}T00:00:00Z`);
  const days = Math.round((b.getTime() - a.getTime()) / 864e5) + 1;
  if (days <= 7) return "week";
  const lastDay = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0)).getUTCDate();
  if (a.getUTCDate() === 1 && b.getUTCDate() === lastDay && a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear()) return "month";
  return "range";
}
const trendNum = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

// X-axis tick; turned when there are many periods.
function TrendXTick(p: { x?: number; y?: number; payload?: { value: string }; labels: Record<string, string>; turn?: boolean }) {
  const { x = 0, y = 0, payload, labels, turn } = p;
  const key = payload?.value ?? "";
  return (
    <text x={x} y={y + 12} textAnchor={turn ? "end" : "middle"} transform={turn ? `rotate(-35 ${x} ${y + 12})` : undefined} style={{ fill: "var(--text-sub)", fontSize: 12, fontFamily: "'DM Mono', monospace" }}>
      {labels[key] ?? key}
    </text>
  );
}

// Hover card. With organisations selected it lists only those, each with the metric on show AND the other counts (articles,
// LLM mentions, posts per platform). With none selected it lists every organisation's value for the metric.
function TrendTooltip(p: { active?: boolean; payload?: any[]; label?: string; selected: Set<string>; labels: Record<string, string>; colorOf: (org: string) => string; scores: Record<string, Record<string, TrendScores>>; metric: { label: string; unit: string }; ranked: boolean }) {
  const { active, payload, label, selected, labels, colorOf, scores, metric, ranked } = p;
  if (!active || !payload || !payload.length) return null;
  const shown = selected.size ? payload.filter((x) => selected.has(String(x.dataKey))) : payload;
  if (!shown.length) return null;
  // Ranked: highest first, tied values share a rank number.
  const items = ranked ? [...shown].sort((a, b) => Number(b.value) - Number(a.value)) : shown;
  const rankOf = (x: any) => items.findIndex((y) => Number(y.value) === Number(x.value)) + 1;
  const place = (x: any) => (ranked ? <span style={{ color: "var(--text-sub)", fontWeight: 400, minWidth: 22, display: "inline-block" }}>{rankOf(x)}.</span> : null);
  const unit = metric.unit;
  const dim: React.CSSProperties = { color: "var(--text-sub)" };
  return (
    <div style={{ background: "var(--bg-card)", border: "1px solid var(--border-col)", borderRadius: 8, padding: "8px 12px", fontSize: 13, fontFamily: "'DM Mono', monospace", color: "var(--text-main)", boxShadow: "0 8px 24px rgba(0,0,0,.25)", maxWidth: 330 }}>
      <div style={{ fontWeight: 600, marginBottom: 6 }}>{labels[label ?? ""] ?? label}</div>
      {selected.size ? items.map((x) => {
        const org = String(x.dataKey), s = scores[label ?? ""]?.[org];
        return (
          <div key={org} style={{ marginBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
              {place(x)}<span style={{ width: 8, height: 8, borderRadius: "50%", background: colorOf(org), flexShrink: 0 }} />{org}
            </div>
            {s ? (
              <div style={{ paddingLeft: 14, lineHeight: 1.55 }}>
                <div><strong>{metric.label}: {trendNum(Number(x.value))}{unit}</strong></div>
                <div style={dim}>SoV {trendNum(s.sovScore)}%</div>
                <div style={dim}>articles: TV {s.tv ?? "–"} · print {s.print ?? "–"} · all {s.articles}</div>
                <div style={dim}>LLM mentions {s.mentions ?? "–"}</div>
                <div style={dim}>posts: LinkedIn {s.li ?? "–"} · X {s.x ?? "–"} · Instagram {s.ig ?? "–"} · YouTube {s.yt ?? "–"}</div>
              </div>
            ) : <div style={{ paddingLeft: 14, ...dim }}>{metric.label}: {trendNum(Number(x.value))}{unit}</div>}
          </div>
        );
      }) : items.map((x) => (
        <div key={x.dataKey} style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {place(x)}<span style={{ width: 8, height: 8, borderRadius: "50%", background: colorOf(String(x.dataKey)), flexShrink: 0 }} />
          <span>{x.dataKey}: {trendNum(Number(x.value))}{unit}</span>
        </div>
      ))}
    </div>
  );
}

interface Schedule {
  id: number;
  label: string;
  orgs: string[];
  clientName: string;
  scopeKeywords: string[] | null;
  recipientEmail: string | null;
  runHourIst: number;
  runMinuteIst: number;
  active: boolean;
  lastRunAt: string | null;
  lastRunStatus: string | null;
}

function formatIstTime(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour < 12 ? "AM" : "PM";
  return `${h12}:${String(minute).padStart(2, "0")} ${ampm} IST`;
}

type LogLevel = "head" | "ok" | "warn" | "err" | "";

interface LogEntry {
  msg: string;
  level: LogLevel;
}

/* ── Slide-up animation hook ─────────────────────────────────────────────── */
function useSlideUp(delay = 0) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), delay);
    return () => clearTimeout(t);
  }, [delay]);
  return visible;
}

function SlideUp({
  children,
  delay = 0,
  style = {},
}: {
  children: React.ReactNode;
  delay?: number;
  style?: React.CSSProperties;
}) {
  const visible = useSlideUp(delay);
  return (
    <div
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(18px)",
        transition: "opacity 0.5s cubic-bezier(.22,1,.36,1), transform 0.5s cubic-bezier(.22,1,.36,1)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/* ── Count-up number ─────────────────────────────────────────────────────── */
function CountUp({ target, suffix = "" }: { target: number; suffix?: string }) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    let cur = 0;
    const step = Math.max(1, Math.ceil(target / 40));
    const iv = setInterval(() => {
      cur = Math.min(cur + step, target);
      setVal(cur);
      if (cur >= target) clearInterval(iv);
    }, 28);
    return () => clearInterval(iv);
  }, [target]);
  return <>{val.toLocaleString()}{suffix}</>;
}

/* ── Token colours ───────────────────────────────────────────────────────── */
const C = {
  bg:        "var(--bg-app)",
  surface:   "var(--elevate-1)",
  border:    "var(--border-col)",
  gold:      "var(--accent-amber)",
  goldLight: "var(--accent-amber)",
  green:     "var(--accent-green)",
  muted:     "var(--text-sub)",
  text:      "var(--text-main)",
  textHi:    "var(--text-main)",
};

/* ── Shared input style ──────────────────────────────────────────────────── */
const inputStyle: React.CSSProperties = {
  background: "var(--elevate-1)",
  border: `1px solid var(--border-col)`,
  borderRadius: 8,
  padding: "8px 12px",
  color: C.text,
  fontFamily: "'DM Mono', monospace",
  fontSize: 18,
  outline: "none",
  width: "100%",
  boxSizing: "border-box",
  transition: "border-color .2s",
};

// Inputs inside dialogs sit on a solid card: a solid field and solid text colour (the shared style is a see-through tint).
const dialogInputStyle: React.CSSProperties = { ...inputStyle, background: "var(--bg-inset)", color: "var(--text-main)", fontSize: 16 };

/* ── Module-level card/label components (must be outside Home to avoid remount on re-render) ── */
function Card({ children, style = {} }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{
      background: C.surface,
      border: `1px solid ${C.border}`,
      borderRadius: 14,
      padding: "20px 22px",
      transition: "border-color .3s",
      ...style,
    }}>
      {children}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".18em", textTransform: "uppercase", color: C.gold, marginBottom: 14 }}>
      {children}
    </div>
  );
}

export default function Home() {
  const { user, logout } = useAuth();
  const [, navigate] = useLocation();

  const [selectedOrgs, setSelectedOrgs] = useState<string[]>(["Council on Energy, Environment and Water", "CSTEP"]);
  const [customOrgs, setCustomOrgs] = useState<{ name: string; ytHandle: string }[]>([]);
  const [orgCustomInput, setOrgCustomInput] = useState("");
  const [orgYtHandleInput, setOrgYtHandleInput] = useState("");

  // Unified social handles — pre-populated from hardcoded defaults, user-editable.
  // HANDLES_DEFAULTS_VERSION must be bumped whenever the ORG_*_HANDLES constants
  // above change, so a stale localStorage cache (from a previous defaults version)
  // doesn't shadow the updated values — otherwise code edits to these handles
  // silently never reach users with a saved cache.
  const [handlesOpen, setHandlesOpen] = useState(false);
  const [orgHandleOverrides, setOrgHandleOverrides] = useState<Record<string, { twitter: string; instagram: string; youtube: string; linkedin: string }>>(() => {
    const defaults: Record<string, { twitter: string; instagram: string; youtube: string; linkedin: string }> = {};
    for (const org of DEFAULT_ORGS) {
      defaults[org] = {
        twitter:   ORG_TW_HANDLES[org] || "",
        instagram: ORG_IG_HANDLES[org] || "",
        youtube:   ORG_YT_HANDLES[org] || "",
        linkedin:  ORG_LI_HANDLES[org] || "",
      };
    }
    try {
      const saved = localStorage.getItem("emerald_handles");
      const savedVersion = localStorage.getItem("emerald_handles_version");
      if (saved && savedVersion === String(HANDLES_DEFAULTS_VERSION)) {
        // Cache matches the current code defaults — merge in any custom orgs /
        // user edits on top of the (unchanged) defaults.
        const parsed = JSON.parse(saved) as Record<string, { twitter: string; instagram: string; youtube: string; linkedin: string }>;
        return { ...defaults, ...parsed };
      }
      if (saved) {
        // Defaults changed since this cache was written — keep entries for orgs
        // NOT in the current default set (custom orgs the user added), but let
        // freshly-updated code defaults win for known orgs.
        const parsed = JSON.parse(saved) as Record<string, { twitter: string; instagram: string; youtube: string; linkedin: string }>;
        const customOnly = Object.fromEntries(Object.entries(parsed).filter(([org]) => !DEFAULT_ORGS.includes(org)));
        return { ...defaults, ...customOnly };
      }
    } catch {}
    return defaults;
  });
  const [handlesSaved, setHandlesSaved] = useState(false);
  // The shared org list, loaded from the server (single source of truth for
  // every account). Falls back to the compiled-in defaults until the fetch
  // resolves / if the API is unreachable.
  const [handleOrgList, setHandleOrgList] = useState<string[]>(DEFAULT_ORGS);
  const [handlesSyncing, setHandlesSyncing] = useState(false);

  const [dateFrom, setDateFrom] = useState(() => defaultDateRange().from);
  const [dateTo, setDateTo] = useState(() => defaultDateRange().to);
  const [clientName, setClientName] = useState("Chetan Bhattacharji");
  const [reportType, setReportType] = useState<ReportType>("full");
  const [reportFilters, setReportFilters] = useState<ReportFilters>(DEFAULT_REPORT_FILTERS);
  const [subjectOrg, setSubjectOrg] = useState("");
  // Benchmark / snapshot made from a report already in the list (free — no re-run).
  const [deriveState, setDeriveState] = useState<{ file: string; orgs: string[]; type: "benchmark" | "snapshot"; org: string; busy: boolean; error: string; period: { from: string; to: string } | null; from: string; to: string } | null>(null);

  const [scopeOpen, setScopeOpen] = useState(false);
  const [scopeKeywords, setScopeKeywords] = useState<string[]>([...DEFAULT_SCOPE]);
  const [scopeInput, setScopeInput] = useState("");

  const [aeoOpen, setAeoOpen] = useState(false);
  const [aeoQueries, setAeoQueries] = useState<string[]>([...DEFAULT_AEO_QUERIES]);
  // Subject-matter framework (air quality / climate / sustainability). The server
  // owns the definitions; the scope keywords and AI-search questions below start
  // from the chosen framework's defaults and stay editable.
  const [frameworks, setFrameworks] = useState<FrameworkInfo[]>([]);
  const [framework, setFramework] = useState("air-quality");
  // Data a previous run collected (steps 1–4b). Ticking "use saved data" re-runs from it
  // without fetching anything again; the server checks it was saved for exactly this run.
  const [savedData, setSavedData] = useState<SavedData[]>([]);
  const [useSaved, setUseSaved] = useState(false);
  const [aeoInput, setAeoInput] = useState("");
  const [aeoEditIdx, setAeoEditIdx] = useState<number | null>(null);
  const [aeoEditVal, setAeoEditVal] = useState("");

  const [confirmState, setConfirmState] = useState<{ message: string; onConfirm: () => void } | null>(null);
  function withConfirm(message: string, action: () => void) { setConfirmState({ message, onConfirm: action }); }

  const activeFramework = frameworks.find((f) => f.id === framework);
  // "All scopes" is not a subject: it collects every post and article of the period on any subject, sorts them into scopes and
  // makes the long report (Press + Social, Client View layout) and publishes the Interactive data. The report type, scope keywords and AEO questions do not apply.
  const isAll = framework === "all";
  const defaultScopeFor = (id: string) => frameworks.find((f) => f.id === id)?.defaultScope ?? DEFAULT_SCOPE;
  const defaultAeoFor = (id: string) => frameworks.find((f) => f.id === id)?.aeoQuestions ?? DEFAULT_AEO_QUERIES;
  const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

  function chooseFramework(id: string) {
    if (id === framework) return;
    if (id === "all") { setFramework("all"); setReportType("full"); setUseSaved(false); return; }
    const apply = () => {
      setFramework(id);
      setScopeKeywords([...defaultScopeFor(id)]);
      setAeoQueries([...defaultAeoFor(id)]);
    };
    const edited = framework !== "all" && !sameList(scopeKeywords, defaultScopeFor(framework)) || !sameList(aeoQueries, defaultAeoFor(framework));
    const name = frameworks.find((f) => f.id === id)?.name ?? id;
    if (edited) withConfirm(`Switch to ${name}? Your edited scope keywords and AI-search questions will be replaced with the ${name} defaults.`, apply);
    else apply();
  }

  // Change-password modal — self-service, for moving off a temp password an
  // admin reset (there's no other way to change a password once logged in).
  const [pwOpen, setPwOpen] = useState(false);
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNew, setPwNew] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [pwError, setPwError] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwSaved, setPwSaved] = useState(false);

  function closePwModal() {
    setPwOpen(false); setPwCurrent(""); setPwNew(""); setPwConfirm(""); setPwError(""); setPwSaved(false);
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError("");
    if (pwNew.length < 6) { setPwError("New password must be at least 6 characters"); return; }
    if (pwNew !== pwConfirm) { setPwError("New passwords do not match"); return; }
    setPwSaving(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ currentPassword: pwCurrent, newPassword: pwNew }),
      });
      const data = await res.json();
      if (!res.ok) { setPwError(data.error || "Could not change password."); return; }
      setPwSaved(true);
      setPwCurrent(""); setPwNew(""); setPwConfirm("");
    } catch {
      setPwError("Network error — please try again.");
    } finally {
      setPwSaving(false);
    }
  }

  const [activeTab, setActiveTab] = useState<"dashboard" | "reports" | "interactive" | "trends" | "scheduler" | "handles">("dashboard");

  // Handles tab — new org add form
  const [hNewOrg, setHNewOrg]   = useState("");
  const [hNewTw,  setHNewTw]    = useState("");
  const [hNewIg,  setHNewIg]    = useState("");
  const [hNewYt,  setHNewYt]    = useState("");
  const [hNewLi,  setHNewLi]    = useState("");

  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const runIdRef = useRef<string | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [progress, setProgress] = useState(0);
  const [trendStatus, setTrendStatus] = useState<{ text: string; ok: boolean } | null>(null);

  const [result, setResult] = useState<{ htmlName: string; costInr?: number; interactiveName?: string } | null>(null);
  const [prevReports, setPrevReports] = useState<ReportFile[]>([]);
  const [trendReports, setTrendReports] = useState<TrendReport[]>([]);
  const [trendsLoading, setTrendsLoading] = useState(false);
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>("sov");
  const [trendPlatform, setTrendPlatform] = useState<TrendPlatform>("all");
  // Width of the Trends chart, measured, so the period labels are turned only when they do not fit side by side.
  const [trendBox, setTrendBox] = useState<HTMLDivElement | null>(null);
  const [trendWidth, setTrendWidth] = useState(0);
  useEffect(() => {
    if (!trendBox) return;
    const read = () => setTrendWidth(trendBox.getBoundingClientRect().width);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(trendBox);
    return () => ro.disconnect();
  }, [trendBox]);
  // The organisations selected in the Trends chart (one or several); the others are greyed out. Empty = all shown normally.
  const [focusedTrendOrgs, setFocusedTrendOrgs] = useState<string[]>([]);
  // Hover list in rank order (highest first); remembered in this browser.
  const [trendRanked, setTrendRankedState] = useState<boolean>(() => { try { return localStorage.getItem("trendRanked") === "1"; } catch { return false; } });
  const setTrendRanked = (v: boolean) => { setTrendRankedState(v); try { localStorage.setItem("trendRanked", v ? "1" : "0"); } catch { /* optional */ } };
  // Which subject's reports are plotted (reports of different subjects are not comparable).
  const [trendSubject, setTrendSubject] = useState<string | null>(null);
  const [trendKind, setTrendKind] = useState<TrendKind | null>(null);

  // ── Scheduler tab ──────────────────────────────────────────────────────────
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [schedulesLoading, setSchedulesLoading] = useState(false);
  const [scheduleFormOpen, setScheduleFormOpen] = useState<"new" | number | null>(null);
  const [scheduleFormOrgs, setScheduleFormOrgs] = useState<string[]>([]);
  const [scheduleFormLabel, setScheduleFormLabel] = useState("");
  const [scheduleFormClientName, setScheduleFormClientName] = useState("");
  const [scheduleFormEmail, setScheduleFormEmail] = useState("");
  const [scheduleFormScope, setScheduleFormScope] = useState("");
  const [scheduleFormHour, setScheduleFormHour] = useState(5);
  const [scheduleFormMinute, setScheduleFormMinute] = useState(0);
  const [scheduleSaving, setScheduleSaving] = useState(false);

  const logBoxRef = useRef<HTMLDivElement>(null);
  const [quoteIdx, setQuoteIdx] = useState(0);

  useEffect(() => {
    if (!running) return;
    const iv = setInterval(() => setQuoteIdx(i => (i + 1) % LOADING_QUOTES.length), 4200);
    return () => clearInterval(iv);
  }, [running]);

  function detectPhase(entries: LogEntry[]): string {
    const last = [...entries].reverse().find(l => l.msg?.trim());
    if (!last) return "Initialising…";
    const m = last.msg.toLowerCase();
    if (m.includes("done") || m.includes("✓")) return "Finalising report…";
    if (m.includes("html") || m.includes("build") || m.includes("render")) return "Compiling intelligence report…";
    if (m.includes("social") || m.includes("twitter") || m.includes("instagram") || m.includes("linkedin")) return "Measuring social engagement…";
    if (m.includes("youtube")) return "Analysing YouTube presence…";
    if (m.includes("aeo") || m.includes("claude") || m.includes("haiku") || m.includes("gpt") || m.includes("perplexity") || m.includes("gemini") || m.includes("sonar")) return "Running AI visibility probes…";
    if (m.includes("tv") || m.includes("television") || m.includes("broadcast")) return "Scanning TV broadcast coverage…";
    if (m.includes("scrape") || m.includes("article")) return "Reading article content…";
    if (m.includes("serper") || m.includes("search") || m.includes("site:")) return "Searching news archives…";
    return "Processing data…";
  }

  const allOrgs = [
    ...handleOrgList,
    ...customOrgs.map(o => o.name).filter(n => !handleOrgList.includes(n)),
  ];
  const orgCount = selectedOrgs.length;

  // ── Trends tab — derived chart data ───────────────────────────────────────
  // The same four subjects as the report formats, always on show: Air quality, Climate, Sustainability and All scopes.
  const trendSubjects = Object.keys(TREND_SUBJECT_LABELS);
  // The current scheduled feed is All-Scope; show its latest weekly series by default.
  const trendSubjectActive = trendSubject && trendSubjects.includes(trendSubject) ? trendSubject : "All";
  const trendAll = trendSubjectActive === "All";
  // All scopes counts every post of the week; the AI-assistant measurement is not used there (LLM mentions are left out).
  const trendMetricsShown = TREND_METRICS.filter((m) => !(trendAll && m.key === "mentions"));
  const trendNoteOf = (m: { key: string; note: string }) => (m.key === "sov"
    ? "Share of voice is the average of an organisation's news share and social share, as a percentage of all organisations. AI-assistant answers are excluded."
    : m.note);
  // Prefer the labelled Interactive data for an identical period. Keep earlier
  // subject reports when there is no matching Interactive period.
  const byPeriod = new Map<string, TrendReport>();
  for (const r of trendReports) {
    if ((r.trendSubject ?? trendSubjectOfFile(r.file)) !== trendSubjectActive) continue;
    // Climate and sustainability use only their labelled All-Scope subsets.
    if ((trendSubjectActive === "Climt" || trendSubjectActive === "Sust") && !r.trendSubject) continue;
    const key = `${r.dateFrom}|${r.dateTo}`;
    const prior = byPeriod.get(key);
    if (!prior || (r.trendSubject && !prior.trendSubject) ||
      (Boolean(r.trendSubject) === Boolean(prior.trendSubject) &&
        (r.orgs.length > prior.orgs.length ||
          (r.orgs.length === prior.orgs.length && r.generatedAt > prior.generatedAt)))) byPeriod.set(key, r);
  }
  const trendOfSubject = Array.from(byPeriod.values()).map((r) => ({
    ...r,
    scores: trendAll || r.trendSubject ? r.scores : Object.fromEntries(Object.entries(r.scores).map(([org, s]) => [
      org, { ...s, sovScore: Math.round((s.pressShare + s.socialShare) / 2 * 10) / 10 },
    ])),
  }));
  const trendKinds = (["week", "month", "range"] as TrendKind[]).filter((k) => trendOfSubject.some((r) => trendKindOf(r.dateFrom, r.dateTo) === k));
  const trendKindActive: TrendKind = trendKind && trendKinds.includes(trendKind) ? trendKind : trendKinds[0] ?? "week";
  const trendShown = trendOfSubject.filter((r) => trendKindOf(r.dateFrom, r.dateTo) === trendKindActive);
  const trendOrgs = Array.from(new Set(trendShown.flatMap((r) => r.orgs)));
  const trendSorted = [...trendShown].sort((a, b) => a.dateFrom.localeCompare(b.dateFrom) || a.dateTo.localeCompare(b.dateTo));
  const trendLabels: Record<string, string> = {};
  // A label is up to ~14 characters (about 105px): keep them flat while each period has that much room, otherwise turn them.
  const trendTurn = trendSorted.length > 1 && trendWidth > 0 && (trendWidth - 110) / trendSorted.length < 112;
  const trendChartData = trendSorted.map((r, idx) => {
    const key = `${r.dateFrom}|${r.dateTo}|${idx}`;
    trendLabels[key] = trendPeriodLabel(r.dateFrom, r.dateTo);
    const row: Record<string, string | number> = { key };
    for (const org of trendOrgs) {
      const s = r.scores[org];
      if (s) { const v = trendValueOf(s, trendMetric, trendPlatform); if (v !== undefined) row[org] = v; }
    }
    return row;
  });
  const trendNoCounts = trendSorted.filter((r) => !Object.values(r.scores).some((sc) => trendValueOf(sc, trendMetric, trendPlatform) !== undefined)).map((r) => trendPeriodLabel(r.dateFrom, r.dateTo));
  const trendLongLabels: Record<string, string> = Object.fromEntries(trendSorted.map((r, idx) => [`${r.dateFrom}|${r.dateTo}|${idx}`, trendPeriodLabel(r.dateFrom, r.dateTo, true)]));
  // One distinct colour per organisation (lib/org-colours.ts); an organisation keeps its colour when others are added.
  const trendColorOf = (org: string) => orgColour(Math.max(0, trendOrgs.indexOf(org)));
  const focusedSet = new Set(focusedTrendOrgs.filter((o) => trendOrgs.includes(o)));
  const trendScoresByKey: Record<string, Record<string, TrendScores>> = Object.fromEntries(trendSorted.map((r, idx) => [`${r.dateFrom}|${r.dateTo}|${idx}`, r.scores]));
  function toggleTrendOrg(org: string) {
    setFocusedTrendOrgs((cur) => (cur.includes(org) ? cur.filter((o) => o !== org) : [...cur, org]));
  }

  // Derived handle maps — read from orgHandleOverrides (user-editable)
  const allOrgHandles: Record<string, string> = Object.fromEntries(
    Object.entries(orgHandleOverrides).map(([org, h]) => [org, h.youtube]).filter(([, v]) => v)
  );
  const allTwHandles: Record<string, string> = Object.fromEntries(
    Object.entries(orgHandleOverrides).map(([org, h]) => [org, h.twitter]).filter(([, v]) => v)
  );
  const allIgHandles: Record<string, string> = Object.fromEntries(
    Object.entries(orgHandleOverrides).map(([org, h]) => [org, h.instagram]).filter(([, v]) => v)
  );
  const allLiHandles: Record<string, string> = Object.fromEntries(
    Object.entries(orgHandleOverrides).map(([org, h]) => [org, h.linkedin]).filter(([, v]) => v)
  );

  function setHandle(org: string, platform: "twitter" | "instagram" | "youtube" | "linkedin", value: string) {
    setOrgHandleOverrides(prev => ({
      ...prev,
      [org]: { ...(prev[org] || { twitter: "", instagram: "", youtube: "", linkedin: "" }), [platform]: value },
    }));
  }

  const loadPrev = useCallback(async () => {
    try {
      const res = await fetch("/api/outputs", { credentials: "include" });
      const files: ReportFile[] = await res.json();
      setPrevReports(files);
    } catch {}
  }, []);

  useEffect(() => { loadPrev(); }, [loadPrev]);

  const loadSavedData = useCallback(async () => {
    try {
      const res = await fetch("/api/checkpoints", { credentials: "include" });
      const body = (await res.json()) as { checkpoints?: SavedData[] };
      setSavedData(Array.isArray(body.checkpoints) ? body.checkpoints : []);
    } catch {}
  }, []);
  useEffect(() => { if (!running) loadSavedData(); }, [running, loadSavedData]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/frameworks", { credentials: "include" });
        const body = (await res.json()) as { frameworks?: FrameworkInfo[] };
        if (Array.isArray(body.frameworks)) setFrameworks(body.frameworks);
      } catch {}
    })();
  }, []);

  const loadTrends = useCallback(async () => {
    setTrendsLoading(true);
    try {
      const res = await fetch("/api/trends", { credentials: "include" });
      const body = (await res.json()) as { reports: TrendReport[] };
      setTrendReports(body.reports || []);
    } catch {} finally {
      setTrendsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== "trends") return;
    void loadTrends();
    const refresh = () => { if (document.visibilityState === "visible") void loadTrends(); };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [activeTab, loadTrends]);

  const loadSchedules = useCallback(async () => {
    setSchedulesLoading(true);
    try {
      const res = await fetch("/api/schedules", { credentials: "include" });
      const body = (await res.json()) as { schedules: Schedule[] };
      setSchedules(body.schedules || []);
    } catch {} finally {
      setSchedulesLoading(false);
    }
  }, []);

  useEffect(() => { if (activeTab === "scheduler") loadSchedules(); }, [activeTab, loadSchedules]);

  function openNewScheduleForm() {
    setScheduleFormOrgs([]);
    setScheduleFormLabel("");
    setScheduleFormClientName("");
    setScheduleFormEmail("");
    setScheduleFormScope("");
    setScheduleFormHour(5);
    setScheduleFormMinute(0);
    setScheduleFormOpen("new");
  }

  function openEditScheduleForm(s: Schedule) {
    setScheduleFormOrgs(s.orgs);
    setScheduleFormLabel(s.label);
    setScheduleFormClientName(s.clientName);
    setScheduleFormEmail(s.recipientEmail || "");
    setScheduleFormScope((s.scopeKeywords || []).join(", "));
    setScheduleFormHour(s.runHourIst);
    setScheduleFormMinute(s.runMinuteIst);
    setScheduleFormOpen(s.id);
  }

  function toggleScheduleFormOrg(org: string) {
    setScheduleFormOrgs((prev) => (prev.includes(org) ? prev.filter((o) => o !== org) : [...prev, org]));
  }

  function selectAllScheduleOrgs() { setScheduleFormOrgs([...allOrgs]); }
  function deselectAllScheduleOrgs() { setScheduleFormOrgs([]); }

  async function saveSchedule() {
    if (!scheduleFormOrgs.length) { alert("Select at least one organisation."); return; }
    if (!scheduleFormClientName.trim()) { alert("Client name is required."); return; }
    setScheduleSaving(true);
    const payload = {
      orgs: scheduleFormOrgs,
      label: scheduleFormLabel.trim() || scheduleFormClientName.trim(),
      clientName: scheduleFormClientName.trim(),
      recipientEmail: scheduleFormEmail.trim() || null,
      scopeKeywords: scheduleFormScope.split(",").map((s) => s.trim()).filter(Boolean),
      runHourIst: scheduleFormHour,
      runMinuteIst: scheduleFormMinute,
    };
    try {
      const isNew = scheduleFormOpen === "new";
      const url = isNew ? "/api/schedules" : `/api/schedules/${scheduleFormOpen}`;
      const res = await fetch(url, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}) as { error?: string });
        alert("Error: " + (err.error || res.status));
        return;
      }
      setScheduleFormOpen(null);
      await loadSchedules();
    } catch (e) {
      alert("Could not save schedule: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setScheduleSaving(false);
    }
  }

  function deleteSchedule(s: Schedule) {
    withConfirm(`Delete the "${s.label}" weekly schedule?\n\nThis stops future auto-generated reports for it — it can't be undone.`, async () => {
      try {
        await fetch(`/api/schedules/${s.id}`, { method: "DELETE", credentials: "include" });
        await loadSchedules();
      } catch {}
    });
  }

  async function toggleScheduleActive(s: Schedule) {
    try {
      await fetch(`/api/schedules/${s.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ active: !s.active }),
      });
      await loadSchedules();
    } catch {}
  }

  // ── Shared org handles (server-backed) ────────────────────────────────────
  // The org_handles table is the single source of truth: any account can edit
  // it and every account sees the latest. Loaded on mount and whenever the
  // Handles tab is opened, so edits made elsewhere show up without a reload.
  type HandleRow = { org: string; linkedin: string; twitter: string; instagram: string; youtube: string };
  const refreshHandles = useCallback(async () => {
    try {
      const res = await fetch("/api/handles", { credentials: "include" });
      if (!res.ok) return;
      const rows = (await res.json()) as HandleRow[];
      if (!Array.isArray(rows) || rows.length === 0) return;
      const map: Record<string, { twitter: string; instagram: string; youtube: string; linkedin: string }> = {};
      for (const r of rows) {
        map[r.org] = {
          twitter: r.twitter || "",
          instagram: r.instagram || "",
          youtube: r.youtube || "",
          linkedin: r.linkedin || "",
        };
      }
      setHandleOrgList(rows.map((r) => r.org));
      // Server values win; keep any local-only orgs the user just added.
      setOrgHandleOverrides((prev) => ({ ...prev, ...map }));
      try { localStorage.setItem("emerald_handles", JSON.stringify(map)); } catch {}
    } catch {
      /* offline — keep whatever's in state */
    }
  }, []);

  useEffect(() => { refreshHandles(); }, [refreshHandles]);
  useEffect(() => {
    if (activeTab === "handles") refreshHandles();
  }, [activeTab, refreshHandles]);

  // Mirror handles to localStorage as an offline fallback (server is authoritative).
  useEffect(() => {
    try {
      localStorage.setItem("emerald_handles", JSON.stringify(orgHandleOverrides));
      localStorage.setItem("emerald_handles_version", String(HANDLES_DEFAULTS_VERSION));
    } catch {}
  }, [orgHandleOverrides]);

  // Persist the full working set to the shared table (used by "Save Handles").
  const saveHandlesToServer = useCallback(async () => {
    setHandlesSyncing(true);
    try {
      const res = await fetch("/api/handles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(orgHandleOverrides),
      });
      if (res.ok) {
        await refreshHandles();
        setHandlesSaved(true);
        setTimeout(() => setHandlesSaved(false), 2200);
      }
    } catch {
      /* leave the local copy; user can retry */
    } finally {
      setHandlesSyncing(false);
    }
  }, [orgHandleOverrides, refreshHandles]);

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logs]);

  function toggleOrg(org: string) {
    setSelectedOrgs((prev) => {
      if (prev.includes(org)) return prev.filter((o) => o !== org);
      return [...prev, org];
    });
  }

  function selectAllOrgs() {
    setSelectedOrgs([...allOrgs]);
  }

  function deselectAllOrgs() {
    setSelectedOrgs([]);
  }

  // Upsert one org into the shared table, then refetch so the new/updated row
  // is visible to every account.
  async function putHandleOrg(org: string, h: { twitter: string; instagram: string; youtube: string; linkedin: string }) {
    try {
      await fetch(`/api/handles/${encodeURIComponent(org)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(h),
      });
      await refreshHandles();
    } catch { /* offline — local state still updated */ }
  }

  // Delete one org from the shared table (e.g. a mistyped name), then refetch
  // so the row disappears for every account. Local working state is pruned too
  // so "Save Handles" can't re-add it.
  function removeHandleOrg(org: string) {
    withConfirm(
      `Remove "${org}" from the shared handle list?\n\nThis deletes the row for every account.`,
      async () => {
        try {
          await fetch(`/api/handles/${encodeURIComponent(org)}`, {
            method: "DELETE",
            credentials: "include",
          });
        } catch { /* offline — still prune locally */ }
        setOrgHandleOverrides((prev) => {
          const next = { ...prev };
          delete next[org];
          return next;
        });
        setHandleOrgList((prev) => prev.filter((o) => o !== org));
        setCustomOrgs((prev) => prev.filter((o) => o.name !== org));
        setSelectedOrgs((prev) => prev.filter((o) => o !== org));
        await refreshHandles();
      },
    );
  }

  function addCustomOrg() {
    const val = orgCustomInput.trim();
    const handle = orgYtHandleInput.trim();
    if (!val || allOrgs.includes(val)) {
      setOrgCustomInput(""); setOrgYtHandleInput(""); return;
    }
    setCustomOrgs((prev) => [...prev, { name: val, ytHandle: handle }]);
    setSelectedOrgs((prev) => [...prev, val]);
    const h = { twitter: "", instagram: "", youtube: handle, linkedin: "" };
    setOrgHandleOverrides(prev => ({ ...prev, [val]: h }));
    void putHandleOrg(val, h);
    setOrgCustomInput(""); setOrgYtHandleInput("");
  }

  function addHandleOrg() {
    const val = hNewOrg.trim();
    if (!val) return;
    if (!allOrgs.includes(val)) {
      setCustomOrgs(prev => [...prev, { name: val, ytHandle: hNewYt.trim() }]);
      setSelectedOrgs(prev => [...prev, val]);
    }
    const h = {
      twitter:   hNewTw.trim().replace(/^@/, ""),
      instagram: hNewIg.trim().replace(/^@/, ""),
      youtube:   hNewYt.trim(),
      linkedin:  hNewLi.trim().replace(/^\/company\//i, ""),
    };
    setOrgHandleOverrides(prev => ({ ...prev, [val]: h }));
    void putHandleOrg(val, h);
    setHNewOrg(""); setHNewTw(""); setHNewIg(""); setHNewYt(""); setHNewLi("");
  }

  function addScope() {
    const val = scopeInput.trim();
    if (!val || scopeKeywords.includes(val)) { setScopeInput(""); return; }
    withConfirm(`Add "${val}" to scope keywords?`, () => {
      setScopeKeywords((p) => [...p, val]);
      setScopeInput("");
    });
  }

  function removeScope(kw: string) {
    withConfirm(`Remove keyword "${kw}" from scope?`, () => setScopeKeywords((p) => p.filter((k) => k !== kw)));
  }

  function resetScope() {
    withConfirm("Reset scope keywords to defaults? All custom keywords will be removed.", () => setScopeKeywords([...defaultScopeFor(framework)]));
  }

  function addAeoQuery() {
    const val = aeoInput.trim();
    if (!val || aeoQueries.includes(val)) { setAeoInput(""); return; }
    withConfirm(`Add this query?\n\n"${val}"`, () => {
      setAeoQueries((p) => [...p, val]);
      setAeoInput("");
    });
  }

  function removeAeoQuery(idx: number) {
    withConfirm(`Remove Q${idx + 1}?\n\n"${aeoQueries[idx]}"`, () => setAeoQueries((p) => p.filter((_, i) => i !== idx)));
  }

  function resetAeoQueries() {
    withConfirm("Reset AEO queries to defaults? All custom queries will be removed.", () => setAeoQueries([...defaultAeoFor(framework)]));
  }

  function startEditAeo(idx: number) { setAeoEditIdx(idx); setAeoEditVal(aeoQueries[idx]); }
  function saveEditAeo() {
    if (aeoEditIdx === null) return;
    const val = aeoEditVal.trim();
    if (!val) { setAeoEditIdx(null); setAeoEditVal(""); return; }
    const original = aeoQueries[aeoEditIdx];
    if (val === original) { setAeoEditIdx(null); setAeoEditVal(""); return; }
    withConfirm(`Save changes to Q${aeoEditIdx + 1}?\n\nBefore: "${original}"\nAfter: "${val}"`, () => {
      setAeoQueries((p) => p.map((q, i) => (i === aeoEditIdx ? val : q)));
      setAeoEditIdx(null); setAeoEditVal("");
    });
  }

  async function openDerive(file: string) {
    try {
      const res = await fetch(`/api/outputs/orgs?file=${encodeURIComponent(file)}`, { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { alert(data.error || "Could not read this report."); return; }
      const orgs: string[] = data.orgs || [];
      const period: { from: string; to: string } | null = data.period || null;
      setDeriveState({ file, orgs, type: "benchmark", org: orgs[0] ?? "", busy: false, error: "", period, from: period?.from ?? "", to: period?.to ?? "" });
    } catch {
      alert("Could not read this report.");
    }
  }

  async function submitDerive() {
    if (!deriveState || !deriveState.org) return;
    // A shorter window only counts when it differs from the whole report period.
    const p = deriveState.period;
    const custom = deriveState.type === "snapshot" && !!p && (deriveState.from !== p.from || deriveState.to !== p.to);
    if (custom && (!deriveState.from || !deriveState.to || deriveState.from > deriveState.to)) {
      setDeriveState({ ...deriveState, error: "Choose a start date that is on or before the end date." });
      return;
    }
    setDeriveState({ ...deriveState, busy: true, error: "" });
    try {
      const res = await fetch("/api/outputs/derive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ file: deriveState.file, type: deriveState.type, org: deriveState.org, ...(custom ? { from: deriveState.from, to: deriveState.to } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setDeriveState({ ...deriveState, busy: false, error: data.error || "Could not build the report." }); return; }
      setDeriveState(null);
      await loadPrev();
    } catch {
      setDeriveState({ ...deriveState, busy: false, error: "Could not build the report." });
    }
  }

  async function downloadClientReport(htmlName: string) {
    // Benchmark / snapshot files are already client-facing one-org dashboards;
    // the Client View stripping below is for the full report only.
    if (reportTypeOfName(htmlName) !== "full") {
      const a = document.createElement("a");
      a.href = `/api/download/${encodeURIComponent(htmlName)}`;
      a.download = htmlName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }
    try {
      const res = await fetch(`/api/download/${encodeURIComponent(htmlName)}`, { credentials: "include" });
      if (!res.ok) { alert("Could not fetch report."); return; }
      const html = await res.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, "text/html");

      // Remove Action Matrix and Executive Summary from the Client View version
      doc.getElementById("actions")?.remove();
      doc.getElementById("exec")?.remove();

      // Strip internal SENTINEL data-health notes
      doc.querySelectorAll(".sentinel-note").forEach((el) => el.remove());

      // Remove every nav link pointing at a section just deleted — both the
      // desktop sidebar and the mobile bottom nav carry their own "Executive
      // Summary"/"Action Matrix" entries, and a dangling link to a removed
      // section is worse than no link at all. Also drops a sidebar nav-lbl
      // group (e.g. "Report") that's left with no link under it.
      const removeNavLink = (href: string) => {
        doc.querySelectorAll(`a[href="${href}"]`).forEach((link) => {
          const prev = link.previousElementSibling;
          const next = link.nextElementSibling;
          if (prev?.classList.contains("nav-lbl") && (!next || next.classList.contains("nav-lbl"))) {
            prev.remove();
          }
          link.remove();
        });
      };
      removeNavLink("#exec");
      removeNavLink("#actions");

      // This copy is the client-facing version — flip the top-left badge from
      // the default "RESTRICTED" (the full internal build) to say so.
      // Newer reports split the badge into a type line + a duration/period
      // line; older ones are one plain string, so fall back to a text replace.
      const typeBadge = doc.getElementById("reportTypeBadge");
      if (typeBadge) {
        const typeLine = typeBadge.querySelector(".bt-type");
        if (typeLine) typeLine.textContent = "CLIENT VIEW";
        else typeBadge.textContent = typeBadge.textContent!.replace(/^RESTRICTED/, "CLIENT VIEW");
        typeBadge.classList.add("client");
      }

      // Renumber remaining section eyebrows sequentially
      doc.querySelectorAll(".se").forEach((el, idx) => {
        const num = String(idx + 1).padStart(2, "0");
        el.textContent = el.textContent!.replace(/^Section\s+\S+/, `Section ${num}`);
      });

      const clientHtml = "<!DOCTYPE html>" + doc.documentElement.outerHTML;
      const blob = new Blob([clientHtml], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = htmlName.replace(/\.html$/i, "-client.html");
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      alert("Download failed.");
    }
  }

  // Emails a stored report to an address as an HTML attachment. Client View is
  // the default; OK on the second prompt sends the full (restricted) report,
  // which the server only allows for admin accounts.
  // Admin only. Removes the report page, its trend data (so the Trends charts
  // drop it too) and its list entry; the server refuses built-in samples.
  function confirmDeleteReport(htmlName: string) {
    withConfirm(
      `Permanently delete "${htmlName}"?

It is removed from the Reports list and from the Trends charts. This cannot be undone from the app.`,
      async () => {
        try {
          const res = await fetch(`/api/outputs/${encodeURIComponent(htmlName)}`, { method: "DELETE", credentials: "include" });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) { alert(data.error || "Could not delete the report."); return; }
          await loadPrev();
          await loadTrends();
        } catch {
          alert("Could not delete the report.");
        }
      },
    );
  }

  async function emailReport(htmlName: string) {
    const to = window.prompt(`Email ${htmlName} to which address?`);
    if (!to || !to.trim()) return;
    const full = window.confirm("Attach the FULL (restricted) report?\n\nOK = full report (admin only)\nCancel = Client View");
    try {
      const res = await fetch("/api/outputs/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ file: htmlName, to: to.trim(), view: full ? "restricted" : "client" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { alert(data.error || "Could not send the email."); return; }
      alert(`Sent ${data.file} to ${data.to}.`);
    } catch {
      alert("Email failed.");
    }
  }

  const matchingSaved = savedData.find((c) => c.framework === framework && c.dateFrom === dateFrom && c.dateTo === dateTo && c.orgCount === selectedOrgs.length);

  async function startRun() {
    if (!selectedOrgs.length) { alert("Select at least one organisation."); return; }
    if (!isAll && reportType !== "full") {
      if (selectedOrgs.length < 2) { alert("A benchmark or snapshot needs at least two organisations — the subject and the field."); return; }
      if (!selectedOrgs.includes(subjectOrg)) { alert("Choose the subject organisation for the " + REPORT_TYPE_LABELS[reportType].toLowerCase() + "."); return; }
    }
    setRunning(true); setStopping(false); setLogs([]); setProgress(0); setResult(null); setTrendStatus(null);
    runIdRef.current = null;

    const payload = { orgs: selectedOrgs, orgYtHandles: allOrgHandles, orgTwHandles: allTwHandles, orgIgHandles: allIgHandles, orgLiHandles: allLiHandles, dateFrom, dateTo, clientName, scopeKeywords, aeoQueries, framework, resumeFrom: matchingSaved && useSaved && !isAll ? matchingSaved.name : undefined, reportType: isAll ? "full" : reportType, subjectOrg: isAll || reportType === "full" ? undefined : subjectOrg };
    const TOTAL_STEPS = 60;
    let stepCount = 0;

    // Track runId sent by the server so we can poll for the result if the
    // 5-min infrastructure proxy timeout kills the SSE connection mid-run.
    let runId: string | null = null;
    let gotDone = false;

    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      if (!res.ok) { const err = await res.json(); alert("Error: " + (err.error || res.status)); setRunning(false); return; }

      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() || "";
        for (const block of parts) {
          if (!block.trim() || block.startsWith(":")) continue; // skip heartbeat pings
          const lines = block.split("\n");
          let event = "message"; let data = "";
          for (const line of lines) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            if (line.startsWith("data:")) data = line.slice(5).trim();
          }
          if (!data) continue;
          let parsed: { msg?: string; level?: string; htmlName?: string; costInr?: number; runId?: string; interactiveName?: string };
          try { parsed = JSON.parse(data); } catch { continue; }

          if (event === "runId") {
            runId = parsed.runId ?? null;
            runIdRef.current = runId;
          } else if (event === "log") {
            const level = (parsed.level || "") as LogLevel;
            setLogs((prev) => [...prev, { msg: parsed.msg || "", level }]);
            stepCount = Math.min(stepCount + 1, TOTAL_STEPS - 1);
            setProgress(Math.round((stepCount / TOTAL_STEPS) * 100));
            if (parsed.msg?.includes("[TREND]")) {
              const m = parsed.msg.trim();
              if (m.includes("Spike detected")) {
                const match = m.match(/Spike detected: "([^"]+)"/);
                const topic = match ? match[1] : "trend";
                setTrendStatus({ text: `Last run: Trend detected — "${topic}"`, ok: true });
              } else if (m.includes("No spike detected")) {
                setTrendStatus({ text: "Last run: No trend spike detected", ok: false });
              }
            }
          } else if (event === "done") {
            gotDone = true;
            setProgress(100);
            setResult({ htmlName: parsed.htmlName ?? "", costInr: parsed.costInr, interactiveName: parsed.interactiveName });
            await loadPrev();
          } else if (event === "error") {
            gotDone = true;
            setLogs((prev) => [...prev, { msg: "✗ Fatal error: " + parsed.msg, level: "err" }]);
          } else if (event === "cancelled") {
            gotDone = true;
            setLogs((prev) => [...prev, { msg: "⏹ Stopped by user", level: "warn" }]);
          }
        }
      }
    } catch (e: unknown) {
      setLogs((prev) => [...prev, { msg: "✗ Connection dropped: " + (e as Error).message, level: "warn" }]);
    }

    // If the SSE stream closed without a `done` event (proxy timeout kills the
    // connection at ~5 min) but we have a runId, poll the status endpoint until
    // the pipeline finishes on the server.
    if (!gotDone && runId) {
      setLogs((prev) => [...prev, { msg: "⏳ Stream closed — pipeline still running on the server. Checking for the result every 15s (up to 45 min)…", level: "warn" }]);
      setProgress(95);
      const MAX_POLLS = 180; // 180 × 15s = 45 minutes
      for (let i = 0; i < MAX_POLLS; i++) {
        await new Promise(r => setTimeout(r, 15000));
        try {
          const sr = await fetch(`/api/run/status/${runId}`, { credentials: "include" });
          if (!sr.ok) continue;
          const s = await sr.json() as { status: string; htmlName?: string; costInr?: number; msg?: string; interactiveName?: string };
          if (s.status === "done" && (s.htmlName || s.interactiveName)) {
            setProgress(100);
            setResult({ htmlName: s.htmlName ?? "", costInr: s.costInr, interactiveName: s.interactiveName });
            await loadPrev();
            setLogs((prev) => [...prev, { msg: `✓ ${s.interactiveName ? "Interactive data" : "Report"} recovered — ${s.interactiveName || s.htmlName}`, level: "ok" }]);
            break;
          } else if (s.status === "error") {
            setLogs((prev) => [...prev, { msg: `✗ Pipeline error: ${s.msg}`, level: "err" }]);
            break;
          } else {
            const mins = Math.round(((i + 1) * 15) / 60);
            setLogs((prev) => [...prev, { msg: `  Still running… (${mins} min elapsed since stream closed)`, level: "warn" }]);
          }
        } catch { /* network blip — retry */ }
      }
    }

    runIdRef.current = null;
    setRunning(false);
    setStopping(false);
  }

  // Ask the server to stop the in-flight pipeline. The server checks for this
  // between pipeline stages, so the run halts within roughly one stage/batch
  // rather than instantly — the SSE stream then sends a `cancelled` event and
  // closes, which is what actually flips `running` (and `stopping`) back off.
  async function stopRun() {
    if (!runIdRef.current || stopping) return;
    setStopping(true);
    try {
      await fetch(`/api/run/cancel/${runIdRef.current}`, { method: "POST", credentials: "include" });
      setLogs((prev) => [...prev, { msg: "⏳ Stop requested — finishing the current step…", level: "warn" }]);
    } catch {
      setLogs((prev) => [...prev, { msg: "✗ Stop request failed — the run may still be going.", level: "err" }]);
      setStopping(false); // allow retrying the stop click
    }
  }

  function logColor(level: LogLevel) {
    if (level === "head") return C.gold;
    if (level === "ok")   return C.green;
    if (level === "warn") return "#e8a020";
    if (level === "err")  return "#e05353";
    return C.muted;
  }

  return (
    <div style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif", background: C.bg, minHeight: "100vh", color: C.text, position: "relative", overflowX: "hidden" }}>

      {/* ── Benchmark / Snapshot from an existing report ────────────────── */}
      {deriveState && (
        <div
          onClick={() => !deriveState.busy && setDeriveState(null)}
          style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.62)", backdropFilter: "blur(5px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 16px" }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: "var(--bg-card)", border: `1px solid ${C.border}`, borderRadius: 14, padding: "28px 28px 22px", maxWidth: 480, width: "100%", boxShadow: "0 24px 64px rgba(0,0,0,0.55)", display: "flex", flexDirection: "column", gap: 16 }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--accent-on-card)" }}>Benchmark / Snapshot</div>
            <div style={{ fontSize: 13, color: "var(--text-main)", fontFamily: "'DM Mono', monospace", wordBreak: "break-all" }}>{deriveState.file}</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(["benchmark", "snapshot"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setDeriveState({ ...deriveState, type: t })}
                  style={{
                    padding: "7px 14px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer",
                    fontFamily: "'Space Grotesk', sans-serif",
                    background: deriveState.type === t ? "var(--btn-gold-bg)" : "transparent",
                    color: deriveState.type === t ? "var(--btn-gold-text)" : "var(--text-main)",
                    border: `1px solid ${deriveState.type === t ? "var(--btn-gold-bg)" : C.border}`,
                  }}
                >{REPORT_TYPE_LABELS[t]}</button>
              ))}
            </div>
            <div style={{ fontSize: 12, color: "var(--text-sub)", fontFamily: "'DM Mono', monospace" }}>{REPORT_TYPE_HINTS[deriveState.type]}</div>
            <select value={deriveState.org} onChange={(e) => setDeriveState({ ...deriveState, org: e.target.value })} style={dialogInputStyle}>
              {deriveState.orgs.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
            {deriveState.type === "snapshot" && deriveState.period && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-sub)", marginBottom: 5, fontFamily: "'DM Mono', monospace" }}>
                  PERIOD — WITHIN THE REPORT'S {deriveState.period.from} → {deriveState.period.to}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <input type="date" value={deriveState.from} min={deriveState.period.from} max={deriveState.period.to} onChange={(e) => setDeriveState({ ...deriveState, from: e.target.value })} style={{ ...dialogInputStyle, flex: 1 }} />
                  <span style={{ color: C.muted }}>→</span>
                  <input type="date" value={deriveState.to} min={deriveState.period.from} max={deriveState.period.to} onChange={(e) => setDeriveState({ ...deriveState, to: e.target.value })} style={{ ...dialogInputStyle, flex: 1 }} />
                </div>
                {(deriveState.from !== deriveState.period.from || deriveState.to !== deriveState.period.to) ? (
                  <div style={{ fontSize: 12, color: "var(--text-sub)", marginTop: 6, fontFamily: "'DM Mono', monospace", lineHeight: 1.6 }}>
                    Counted from the dated items in this report. AI visibility and YouTube are not dated, so they stay at the whole-report values; the snapshot says so.{" "}
                    <button type="button" onClick={() => setDeriveState({ ...deriveState, from: deriveState.period!.from, to: deriveState.period!.to })} style={{ background: "none", border: "none", color: "var(--accent-on-card)", cursor: "pointer", textDecoration: "underline", padding: 0, fontSize: 12, fontFamily: "'DM Mono', monospace" }}>Use the whole period</button>
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: "var(--text-sub)", marginTop: 6, fontFamily: "'DM Mono', monospace" }}>Whole report period. Pick a shorter window to cut the snapshot to part of it.</div>
                )}
              </div>
            )}
            <div style={{ fontSize: 12, color: "var(--text-sub)", fontFamily: "'DM Mono', monospace" }}>Built from this report's data — no new analysis. Priced ₹{deriveState.type === "snapshot" ? "40–45" : "90–100"}.</div>
            {deriveState.error && <div style={{ fontSize: 13, color: "#e05a5a" }}>{deriveState.error}</div>}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button
                onClick={() => setDeriveState(null)}
                disabled={deriveState.busy}
                style={{ background: "transparent", color: "var(--text-main)", border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 20px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif" }}
              >Cancel</button>
              <button
                onClick={submitDerive}
                disabled={deriveState.busy || !deriveState.org}
                style={{ background: "var(--btn-gold-bg)", color: "var(--btn-gold-text)", border: "none", borderRadius: 8, padding: "8px 22px", fontSize: 14, fontWeight: 700, cursor: "pointer", opacity: deriveState.busy ? 0.6 : 1, fontFamily: "'Space Grotesk', sans-serif" }}
              >{deriveState.busy ? "Building…" : "Create"}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirmation dialog ─────────────────────────────────────────── */}
      {confirmState && (
        <div
          onClick={() => setConfirmState(null)}
          style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.62)", backdropFilter: "blur(5px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 16px" }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: "var(--bg-card)", border: `1px solid ${C.border}`, borderRadius: 14, padding: "28px 28px 22px", maxWidth: 440, width: "100%", boxShadow: "0 24px 64px rgba(0,0,0,0.55)", display: "flex", flexDirection: "column", gap: 20 }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
              <span style={{ fontSize: 22, lineHeight: 1, marginTop: 2 }}>⚠</span>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--accent-on-card)", marginBottom: 8 }}>Confirm Change</div>
                <div style={{ fontSize: 15, color: C.text, lineHeight: 1.65, whiteSpace: "pre-wrap", fontFamily: "'DM Mono', monospace" }}>{confirmState.message}</div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button
                onClick={() => setConfirmState(null)}
                style={{ background: "transparent", color: "var(--text-main)", border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 20px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif" }}
              >Cancel</button>
              <button
                onClick={() => { confirmState.onConfirm(); setConfirmState(null); }}
                style={{ background: "var(--btn-gold-bg)", color: "var(--btn-gold-text)", border: "none", borderRadius: 8, padding: "8px 22px", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif" }}
              >Confirm</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Change Password dialog ──────────────────────────────────────── */}
      {pwOpen && (
        <div
          onClick={closePwModal}
          style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.62)", backdropFilter: "blur(5px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 16px" }}
        >
          <form
            onSubmit={handleChangePassword}
            onClick={(e) => e.stopPropagation()}
            style={{ background: "var(--bg-card)", border: `1px solid ${C.border}`, borderRadius: 14, padding: "28px 28px 22px", maxWidth: 400, width: "100%", boxShadow: "0 24px 64px rgba(0,0,0,0.55)", display: "flex", flexDirection: "column", gap: 16 }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--accent-on-card)" }}>Change Password</div>

            {pwSaved ? (
              <>
                <div style={{ fontSize: 15, color: C.green, lineHeight: 1.6 }}>✓ Password changed. Use it next time you sign in.</div>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    onClick={closePwModal}
                    style={{ background: "var(--btn-gold-bg)", color: "var(--btn-gold-text)", border: "none", borderRadius: 8, padding: "8px 22px", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif" }}
                  >Done</button>
                </div>
              </>
            ) : (
              <>
                {["Current password", "New password", "Confirm new password"].map((label, i) => (
                  <div key={label} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <label style={{ fontSize: 13, color: C.muted }}>{label}</label>
                    <input
                      type="password"
                      autoComplete={i === 0 ? "current-password" : "new-password"}
                      value={i === 0 ? pwCurrent : i === 1 ? pwNew : pwConfirm}
                      onChange={(e) => (i === 0 ? setPwCurrent : i === 1 ? setPwNew : setPwConfirm)(e.target.value)}
                      required
                      style={{ ...dialogInputStyle, fontSize: 15, padding: "8px 10px", borderRadius: 7 }}
                    />
                  </div>
                ))}
                {pwError && <div style={{ fontSize: 14, color: "#e05353" }}>{pwError}</div>}
                <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={closePwModal}
                    style={{ background: "transparent", color: "var(--text-main)", border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 20px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif" }}
                  >Cancel</button>
                  <button
                    type="submit"
                    disabled={pwSaving}
                    style={{ background: "var(--btn-gold-bg)", color: "var(--btn-gold-text)", border: "none", borderRadius: 8, padding: "8px 22px", fontSize: 14, fontWeight: 700, cursor: pwSaving ? "wait" : "pointer", fontFamily: "'Space Grotesk', sans-serif" }}
                  >{pwSaving ? "Saving…" : "Save"}</button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {/* Animated background blobs */}
      <div style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 0, overflow: "hidden" }}>
        <div style={{
          position: "absolute", width: 600, height: 600, borderRadius: "50%",
          background: "radial-gradient(circle, rgba(201,146,42,.1) 0%, transparent 70%)",
          filter: "blur(80px)", top: -150, left: -100,
          animation: "blob-drift-a 14s ease-in-out infinite alternate",
        }} />
        <div style={{
          position: "absolute", width: 500, height: 500, borderRadius: "50%",
          background: "radial-gradient(circle, rgba(76,175,116,.07) 0%, transparent 70%)",
          filter: "blur(80px)", bottom: -80, right: -60,
          animation: "blob-drift-b 18s ease-in-out infinite alternate-reverse",
        }} />
      </div>

      {/* Keyframe animations injected globally */}
      <style>{`
        @keyframes blob-drift-a { from { transform: translate(0,0) scale(1); } to { transform: translate(50px,35px) scale(1.1); } }
        @keyframes blob-drift-b { from { transform: translate(0,0) scale(1); } to { transform: translate(-40px,-30px) scale(1.08); } }
        @keyframes ring-spin { to { transform: rotate(360deg); } }
        @keyframes shine-sweep { from { left: -60%; } to { left: 120%; } }
        @keyframes pulse-dot { 0%,100% { box-shadow: 0 0 0 0 rgba(76,175,116,.5); } 60% { box-shadow: 0 0 0 7px rgba(76,175,116,0); } }
        .mo-org-btn:hover { border-color: rgba(201,146,42,.3) !important; background: var(--elevate-2) !important; color: var(--text-main) !important; }
        .mo-org-btn:hover .mo-org-dot { background: rgba(201,146,42,.5) !important; }
        .mo-gen-btn:not(:disabled):hover { transform: translateY(-2px); box-shadow: 0 8px 32px rgba(201,146,42,.45) !important; }
        .mo-gen-btn:not(:disabled):hover .mo-shine { animation: shine-sweep .6s ease forwards; }
        .mo-card:hover { border-color: rgba(201,146,42,.18) !important; }
        .mo-nav-link:hover { color: var(--accent-amber) !important; background: var(--elevate-2) !important; }
        .mo-icon-btn:hover { background: var(--elevate-2) !important; color: var(--text-main) !important; }
        .mo-stat:hover { transform: translateY(-3px); border-color: rgba(201,146,42,.2) !important; }
        .mo-collapse-btn:hover { color: var(--accent-amber) !important; }
        input[type=date] { color-scheme: inherit; }
        @keyframes quote-fade { 0%,100%{opacity:0;transform:translateY(10px)} 12%,88%{opacity:1;transform:translateY(0)} }
        @keyframes phase-pulse { 0%,100%{opacity:.45} 50%{opacity:1} }
        @keyframes loader-orbit { to{transform:rotate(360deg)} }
        @keyframes loader-inner { to{transform:rotate(-360deg)} }
      `}</style>

      {/* ── Sticky topbar ───────────────────────────────────────────────── */}
      <header style={{
        position: "sticky", top: 0, zIndex: 20,
        background: "color-mix(in srgb, var(--bg-app) 85%, transparent)", backdropFilter: "blur(16px)",
        borderBottom: `1px solid ${C.border}`,
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "14px 40px",
      }}>
        {/* Logo */}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{
            width: 30, height: 30, borderRadius: "50%",
            border: `2px solid ${C.gold}`,
            position: "relative", flexShrink: 0,
            animation: "ring-spin 8s linear infinite",
          }}>
            <div style={{
              position: "absolute", top: 4, left: 4, right: 4, bottom: 4,
              borderRadius: "50%", background: `rgba(201,146,42,.2)`,
            }} />
          </div>
          <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-.01em", color: C.goldLight }}>Starline</span>
          <span style={{
            fontSize: 10, fontWeight: 700, letterSpacing: ".1em",
            background: "rgba(201,146,42,.18)", color: C.gold,
            padding: "2px 7px", borderRadius: 5,
          }}>Tech</span>
        </div>

        {/* Nav */}
        <nav style={{ display: "flex", gap: 4 }}>
          <a onClick={() => setActiveTab("dashboard")} className="mo-nav-link" style={{ padding: "6px 14px", borderRadius: 8, fontSize: 15, fontWeight: 500, textDecoration: "none", cursor: "pointer", transition: "color .2s, background .2s", color: activeTab === "dashboard" ? C.goldLight : C.muted, background: activeTab === "dashboard" ? "var(--elevate-2)" : "transparent" }}>Dashboard</a>
          <a onClick={() => setActiveTab("reports")} className="mo-nav-link" style={{ padding: "6px 14px", borderRadius: 8, fontSize: 15, fontWeight: 500, textDecoration: "none", cursor: "pointer", transition: "color .2s, background .2s", color: activeTab === "reports" ? C.goldLight : C.muted, background: activeTab === "reports" ? "var(--elevate-2)" : "transparent" }}>Reports</a>
          <a onClick={() => setActiveTab("interactive")} className="mo-nav-link" style={{ padding: "6px 14px", borderRadius: 8, fontSize: 15, fontWeight: 500, textDecoration: "none", cursor: "pointer", transition: "color .2s, background .2s", color: activeTab === "interactive" ? C.goldLight : C.muted, background: activeTab === "interactive" ? "var(--elevate-2)" : "transparent" }}>Interactive</a>
          <a onClick={() => setActiveTab("trends")} className="mo-nav-link" style={{ padding: "6px 14px", borderRadius: 8, fontSize: 15, fontWeight: 500, textDecoration: "none", cursor: "pointer", transition: "color .2s, background .2s", color: activeTab === "trends" ? C.goldLight : C.muted, background: activeTab === "trends" ? "var(--elevate-2)" : "transparent" }}>Trends</a>
          <a onClick={() => setActiveTab("scheduler")} className="mo-nav-link" style={{ padding: "6px 14px", borderRadius: 8, fontSize: 15, fontWeight: 500, textDecoration: "none", cursor: "pointer", transition: "color .2s, background .2s", color: activeTab === "scheduler" ? C.goldLight : C.muted, background: activeTab === "scheduler" ? "var(--elevate-2)" : "transparent" }}>Scheduler</a>
          <a onClick={() => setActiveTab("handles")} className="mo-nav-link" style={{ padding: "6px 14px", borderRadius: 8, fontSize: 15, fontWeight: 500, textDecoration: "none", cursor: "pointer", transition: "color .2s, background .2s", color: activeTab === "handles" ? C.goldLight : C.muted, background: activeTab === "handles" ? "var(--elevate-2)" : "transparent" }}>Handles</a>
          {user?.role === "admin" && (
            <a onClick={() => navigate("/admin")} className="mo-nav-link" style={{ padding: "6px 14px", borderRadius: 8, fontSize: 15, fontWeight: 500, color: C.muted, textDecoration: "none", cursor: "pointer", transition: "color .2s, background .2s" }}>Admin</a>
          )}
        </nav>

        {/* Right */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            onClick={() => setPwOpen(true)}
            className="mo-icon-btn"
            style={{ background: "transparent", border: `1px solid ${C.border}`, borderRadius: 7, color: C.muted, padding: "5px 12px", fontSize: 18, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif", transition: "background .2s, color .2s" }}
          >Change Password</button>
          <button
            onClick={async () => { await logout(); navigate("/login"); }}
            className="mo-icon-btn"
            style={{ background: "transparent", border: `1px solid ${C.border}`, borderRadius: 7, color: C.muted, padding: "5px 12px", fontSize: 18, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif", transition: "background .2s, color .2s" }}
          >Logout</button>
          <div style={{
            width: 34, height: 34, borderRadius: 10,
            background: "linear-gradient(135deg, var(--accent-amber) 0%, #6f4e10 100%)",
            color: "#fff", fontSize: 18, fontWeight: 700,
            display: "flex", alignItems: "center", justifyContent: "center",
            flexShrink: 0,
          }}>
            {user?.username ? user.username.slice(0, 2).toUpperCase() : "SA"}
          </div>
        </div>
      </header>

      {/* ── Page content ────────────────────────────────────────────────── */}
      <div style={{ padding: "0 40px 80px", position: "relative", zIndex: 1 }}>

        {activeTab === "dashboard" && (<div>

        {/* Hero */}
        <SlideUp delay={60} style={{ padding: "48px 0 8px" }}>
          <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: ".2em", textTransform: "uppercase", color: C.gold, marginBottom: 14 }}>
            {activeFramework?.short ?? "AQ"} Intelligence Platform
          </div>
          <h1 style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 46, fontWeight: 700, lineHeight: 1.1, letterSpacing: "-.02em", margin: "0 0 8px", color: C.textHi }}>
            {activeFramework?.name ?? "Air Quality"}<br />
            <span style={{
              background: "linear-gradient(90deg, var(--accent-amber) 0%, var(--accent-green) 100%)",
              WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
              backgroundClip: "text",
            }}>Intelligence Report</span>
          </h1>
          <p style={{ fontSize: 18, color: C.muted, marginTop: 8 }}>
            Generate comparative {(activeFramework?.name ?? "Air Quality").toLowerCase()} media intelligence reports with LLM visibility and social media analysis.
          </p>
        </SlideUp>

        {/* Stat bar */}
        <SlideUp delay={130}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, margin: "24px 0 0" }}>
            {[
              { label: "Orgs available",  val: allOrgs.length,       suffix: "" },
              { label: "Orgs selected",   val: orgCount,             suffix: `/ ${allOrgs.length}` },
              { label: "AEO queries",     val: aeoQueries.length,    suffix: "" },
              { label: "API keys active", val: 6,                    suffix: " / 6" },
            ].map((s) => (
              <div key={s.label} className="mo-stat" style={{
                background: C.surface, border: `1px solid ${C.border}`,
                borderRadius: 12, padding: "16px 18px",
                transition: "transform .2s, border-color .2s",
              }}>
                <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 28, fontWeight: 500, color: C.gold, lineHeight: 1 }}>
                  <CountUp target={s.val} suffix={s.suffix} />
                </div>
                <div style={{ fontSize: 15, color: C.muted, marginTop: 6, fontWeight: 500 }}>{s.label}</div>
              </div>
            ))}
          </div>
        </SlideUp>

        {/* API keys info */}
        <SlideUp delay={190}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 16, padding: "9px 16px", background: "rgba(76,175,116,.07)", border: "1px solid rgba(76,175,116,.2)", borderRadius: 100, width: "fit-content" }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: C.green, animation: "pulse-dot 1.8s ease-in-out infinite", flexShrink: 0, display: "inline-block" }} />
            <span style={{ fontSize: 18, color: C.green }}>
              <strong>API keys pre-loaded</strong> — Serper, Claude, OpenAI, Perplexity, Gemini &amp; social keys are active
            </span>
          </div>
        </SlideUp>

        {/* ── Config grid ──────────────────────────────────────────────── */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 24, alignItems: "flex-start" }}>

          {/* Left — Org selector */}
          <SlideUp delay={240} style={{ flex: "2 1 480px", minWidth: 0 }}>
            <div className="mo-card" style={{
              background: C.surface, border: `1px solid ${C.border}`,
              borderRadius: 14, padding: "20px 22px",
              transition: "border-color .3s",
            }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                <SectionLabel>Organisations</SectionLabel>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <button
                    onClick={orgCount === allOrgs.length ? deselectAllOrgs : selectAllOrgs}
                    style={{
                      fontFamily: "'DM Mono', monospace", fontSize: 13,
                      padding: "3px 10px", borderRadius: 6, cursor: "pointer",
                      background: "rgba(76,175,116,.1)", color: "var(--accent-green)",
                      border: `1px solid rgba(76,175,116,.25)`,
                    }}
                  >
                    {orgCount === allOrgs.length ? "Deselect All" : "Select All"}
                  </button>
                  <span style={{
                    fontFamily: "'DM Mono', monospace", fontSize: 15,
                    padding: "3px 10px", borderRadius: 6,
                    background: "rgba(201,146,42,.12)", color: C.gold,
                    border: `1px solid rgba(201,146,42,.2)`,
                  }}>
                    {orgCount} selected
                  </span>
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 7 }}>
                {allOrgs.map((org) => {
                  const on = selectedOrgs.includes(org);
                  return (
                    <button
                      key={org}
                      className="mo-org-btn"
                      onClick={() => toggleOrg(org)}
                      style={{
                        display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4,
                        padding: "9px 11px", borderRadius: 9, cursor: "pointer",
                        background: on ? "rgba(201,146,42,.1)" : "var(--elevate-1)",
                        border: `1px solid ${on ? "rgba(201,146,42,.3)" : "var(--border-col)"}`,
                        color: on ? C.gold : C.muted,
                        fontSize: 18, fontFamily: "'Space Grotesk', sans-serif",
                        textAlign: "left", transition: "all .2s",
                        minWidth: 0, width: "100%", boxSizing: "border-box",
                      }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                        <span className="mo-org-dot" style={{
                          width: 6, height: 6, borderRadius: "50%", flexShrink: 0,
                          background: on ? C.gold : "var(--text-muted)",
                          boxShadow: on ? `0 0 6px ${C.gold}` : "none",
                          transition: "background .2s, box-shadow .2s",
                        }} />
                        <span style={{ minWidth: 0, overflowWrap: "break-word" }}>{org}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {/* Custom org input */}
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    value={orgCustomInput}
                    onChange={(e) => setOrgCustomInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomOrg(); } }}
                    placeholder="Organisation name…"
                    style={{ ...inputStyle, flex: 1 }}
                  />
                  <input
                    value={orgYtHandleInput}
                    onChange={(e) => setOrgYtHandleInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomOrg(); } }}
                    placeholder="@YouTubeHandle (optional)"
                    style={{ ...inputStyle, flex: 1 }}
                  />
                  <button onClick={addCustomOrg} style={{
                    background: "var(--elevate-2)", color: C.text, border: `1px solid ${C.border}`,
                    borderRadius: 8, padding: "8px 14px", fontSize: 18, cursor: "pointer",
                    fontFamily: "'Space Grotesk', sans-serif", whiteSpace: "nowrap",
                  }}>+ Add</button>
                </div>
              </div>
              <div style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 5, fontFamily: "'DM Mono', monospace" }}>
                Each org adds ~5 Serper queries + ~2 Claude calls
              </div>
            </div>
          </SlideUp>

          {/* Right column */}
          <div style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>

            {/* Date range */}
            <SlideUp delay={290}>
              <Card>
                <SectionLabel>Date Range</SectionLabel>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 5, fontFamily: "'DM Mono', monospace" }}>FROM</div>
                    <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} style={inputStyle} />
                  </div>
                  <span style={{ color: C.muted, fontSize: 18, paddingTop: 20 }}>→</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 5, fontFamily: "'DM Mono', monospace" }}>TO</div>
                    <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} style={inputStyle} />
                  </div>
                </div>
                <div style={{ marginTop: 14 }}>
                  <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 5, fontFamily: "'DM Mono', monospace" }}>CLIENT NAME</div>
                  <input value={clientName} onChange={(e) => setClientName(e.target.value)} style={inputStyle} placeholder="Client name (appears in footer)" />
                </div>
                {frameworks.length > 1 && (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 5, fontFamily: "'DM Mono', monospace" }}>SUBJECT AREA</div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {frameworks.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => chooseFramework(f.id)}
                          style={{
                            padding: "7px 14px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer",
                            fontFamily: "'Space Grotesk', sans-serif",
                            background: framework === f.id ? C.gold : "transparent",
                            color: framework === f.id ? "var(--bg-app)" : C.muted,
                            border: `1px solid ${framework === f.id ? C.gold : C.border}`,
                          }}
                        >{f.name}</button>
                      ))}
                      <button
                        type="button"
                        onClick={() => chooseFramework("all")}
                        style={{
                          padding: "7px 14px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer",
                          fontFamily: "'Space Grotesk', sans-serif",
                          background: isAll ? C.gold : "transparent",
                          color: isAll ? "var(--bg-app)" : C.muted,
                          border: `1px solid ${isAll ? C.gold : C.border}`,
                        }}
                      >All scopes</button>
                    </div>
                    <div style={{ fontSize: 10, color: C.muted, marginTop: 6, fontFamily: "'DM Mono', monospace" }}>
                      {isAll
                        ? "Collects all the content published in the period: the organisations' own social posts and every article that names them, on any subject. Each is sorted into Air quality, Climate, Sustainability or Other and made into the long report (Press + Social, Client View layout) in the Reports tab and published to the Interactive tab. Nothing is published if the report fails its checks."
                        : "Sets the topics, filter words and AI-search questions used for this run."}
                    </div>
                  </div>
                )}
                {isAll ? (
                  <div style={{ marginTop: 14, fontSize: 12, color: C.muted, fontFamily: "'DM Mono', monospace", lineHeight: 1.6 }}>
                    REPORT TYPE, scope keywords and AEO questions are not used by All scopes: the result is the long report plus Interactive data.
                  </div>
                ) : (
                <div style={{ marginTop: 14 }}>
                  <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 5, fontFamily: "'DM Mono', monospace" }}>REPORT TYPE</div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {(["full", "benchmark", "snapshot"] as ReportType[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => { setReportType(t); if (t !== "full" && !selectedOrgs.includes(subjectOrg)) setSubjectOrg(selectedOrgs[0] ?? ""); }}
                        style={{
                          padding: "7px 14px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer",
                          fontFamily: "'Space Grotesk', sans-serif",
                          background: reportType === t ? C.gold : "transparent",
                          color: reportType === t ? "var(--bg-app)" : C.muted,
                          border: `1px solid ${reportType === t ? C.gold : C.border}`,
                        }}
                      >{REPORT_TYPE_LABELS[t]}</button>
                    ))}
                  </div>
                  <div style={{ fontSize: 10, color: C.muted, marginTop: 6, fontFamily: "'DM Mono', monospace" }}>{REPORT_TYPE_HINTS[reportType]}</div>
                  {reportType !== "full" && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 5, fontFamily: "'DM Mono', monospace" }}>SUBJECT ORGANISATION</div>
                      <select
                        value={selectedOrgs.includes(subjectOrg) ? subjectOrg : ""}
                        onChange={(e) => setSubjectOrg(e.target.value)}
                        style={inputStyle}
                      >
                        <option value="" disabled>Select from the organisations in this run</option>
                        {selectedOrgs.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                      <div style={{ fontSize: 10, color: C.muted, marginTop: 6, fontFamily: "'DM Mono', monospace" }}>
                        The whole run is still analysed (the field averages need it); only this {REPORT_TYPE_LABELS[reportType].toLowerCase()} is kept. To keep the full report, choose Full report — a benchmark or snapshot can then be made from it in the Reports tab at no cost.
                      </div>
                    </div>
                  )}
                </div>
                )}
              </Card>
            </SlideUp>

            {/* Scope keywords */}
            {!isAll && (<>
            <SlideUp delay={330}>
              <Card>
                <button
                  onClick={() => setScopeOpen(!scopeOpen)}
                  className="mo-collapse-btn"
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", background: "none", border: "none", cursor: "pointer", padding: 0, color: C.gold, transition: "color .2s" }}
                >
                  <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".18em", textTransform: "uppercase" }}>
                    Scope Keywords
                    <span style={{ marginLeft: 8, background: "var(--elevate-2)", color: C.muted, border: `1px solid ${C.border}`, borderRadius: 4, padding: "1px 7px", fontSize: 9, fontWeight: 600, verticalAlign: "middle", fontFamily: "'DM Mono', monospace" }}>optional</span>
                  </span>
                  <span style={{ fontSize: 15, color: C.muted }}>{scopeOpen ? "▲" : "▼"}</span>
                </button>
                {scopeOpen && (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                      {scopeKeywords.map((kw) => (
                        <span key={kw} style={{
                          display: "inline-flex", alignItems: "center", gap: 4,
                          background: "rgba(76,175,116,.08)", color: C.green,
                          border: "1px solid rgba(76,175,116,.2)", borderRadius: 100,
                          padding: "3px 10px", fontSize: 15, fontFamily: "'DM Mono', monospace",
                        }}>
                          {kw}
                          <span onClick={() => removeScope(kw)} style={{ cursor: "pointer", opacity: 0.6 }}>×</span>
                        </span>
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input value={scopeInput} onChange={(e) => setScopeInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addScope(); } }} placeholder="Add keyword…" style={{ ...inputStyle, flex: 1, width: "auto" }} />
                      <button onClick={addScope} style={{ background: "var(--elevate-2)", color: C.text, border: `1px solid ${C.border}`, borderRadius: 8, padding: "6px 12px", fontSize: 15, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif" }}>+ Add</button>
                      <button onClick={resetScope} style={{ background: "transparent", color: C.muted, border: `1px solid ${C.border}`, borderRadius: 8, padding: "6px 12px", fontSize: 15, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif" }}>Reset</button>
                    </div>
                  </div>
                )}
              </Card>
            </SlideUp>

            {/* AEO queries */}
            <SlideUp delay={370}>
              <Card>
                <button
                  onClick={() => setAeoOpen(!aeoOpen)}
                  className="mo-collapse-btn"
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", background: "none", border: "none", cursor: "pointer", padding: 0, color: C.gold, transition: "color .2s" }}
                >
                  <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".18em", textTransform: "uppercase" }}>
                    AEO Discovery Queries
                    <span style={{ marginLeft: 8, background: "var(--elevate-2)", color: C.muted, border: `1px solid ${C.border}`, borderRadius: 4, padding: "1px 7px", fontSize: 9, fontWeight: 600, verticalAlign: "middle", fontFamily: "'DM Mono', monospace" }}>
                      {aeoQueries.length} queries
                    </span>
                  </span>
                  <span style={{ fontSize: 15, color: C.muted }}>{aeoOpen ? "▲" : "▼"}</span>
                </button>
                {aeoOpen && (
                  <div style={{ marginTop: 14 }}>
                    <p style={{ fontSize: 15, color: C.muted, marginBottom: 12, lineHeight: 1.7, fontFamily: "'DM Mono', monospace" }}>
                      Sent to GPT-4o mini, Perplexity Sonar &amp; Gemini 1.5 Flash. Each response naming a tracked org = <strong style={{ color: C.gold }}>10 pts</strong> (max 100). Click to edit inline.
                    </p>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 10, maxHeight: 300, overflowY: "auto" }}>
                      {aeoQueries.map((q, i) => (
                        <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 7, background: "var(--elevate-1)", border: `1px solid ${C.border}`, borderRadius: 7, padding: "7px 10px" }}>
                          <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: C.gold, paddingTop: 3, minWidth: 22, flexShrink: 0 }}>Q{i + 1}</span>
                          {aeoEditIdx === i ? (
                            <div style={{ flex: 1, display: "flex", gap: 5, alignItems: "flex-start" }}>
                              <textarea
                                autoFocus
                                value={aeoEditVal}
                                onChange={(e) => setAeoEditVal(e.target.value)}
                                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); saveEditAeo(); } if (e.key === "Escape") setAeoEditIdx(null); }}
                                style={{ flex: 1, background: "var(--elevate-1)", border: `1px solid ${C.gold}`, borderRadius: 6, padding: "5px 8px", color: C.text, fontSize: 15, fontFamily: "'DM Mono', monospace", outline: "none", resize: "vertical", minHeight: 40 }}
                              />
                              <button onClick={saveEditAeo} style={{ background: C.gold, color: C.bg, border: "none", borderRadius: 5, padding: "4px 10px", fontSize: 10, fontWeight: 700, cursor: "pointer" }}>✓</button>
                              <button onClick={() => setAeoEditIdx(null)} style={{ background: "var(--elevate-2)", color: C.muted, border: "none", borderRadius: 5, padding: "4px 10px", fontSize: 10, cursor: "pointer" }}>✕</button>
                            </div>
                          ) : (
                            <>
                              <span onClick={() => startEditAeo(i)} style={{ flex: 1, fontSize: 15, color: C.muted, lineHeight: 1.55, cursor: "text", paddingTop: 2, fontFamily: "'DM Mono', monospace" }}>{q}</span>
                              <button onClick={() => removeAeoQuery(i)} style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 18, lineHeight: 1, padding: "0 2px", opacity: 0.6 }}>×</button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input value={aeoInput} onChange={(e) => setAeoInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addAeoQuery(); } }} placeholder="Add custom query…" style={{ ...inputStyle, flex: 1, width: "auto" }} />
                      <button onClick={addAeoQuery} style={{ background: "var(--elevate-2)", color: C.text, border: `1px solid ${C.border}`, borderRadius: 8, padding: "6px 12px", fontSize: 15, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif" }}>+ Add</button>
                      <button onClick={resetAeoQueries} style={{ background: "transparent", color: C.muted, border: `1px solid ${C.border}`, borderRadius: 8, padding: "6px 12px", fontSize: 15, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif" }}>Reset</button>
                    </div>
                  </div>
                )}
              </Card>
            </SlideUp>
            </>)}
          </div>
        </div>

        {/* ── Social Handles ──────────────────────────────────────────── */}
        <SlideUp delay={400}>
          <Card style={{ marginTop: 16 }}>
            <button
              onClick={() => setHandlesOpen(!handlesOpen)}
              className="mo-collapse-btn"
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", background: "none", border: "none", cursor: "pointer", padding: 0, color: C.gold, transition: "color .2s" }}
            >
              <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".18em", textTransform: "uppercase" }}>
                Social Handles
                <span style={{ marginLeft: 8, background: "var(--elevate-2)", color: C.muted, border: `1px solid ${C.border}`, borderRadius: 4, padding: "1px 7px", fontSize: 9, fontWeight: 600, verticalAlign: "middle", fontFamily: "'DM Mono', monospace" }}>
                  LI · X · IG · YT per org
                </span>
              </span>
              <span style={{ fontSize: 11, color: C.muted }}>{handlesOpen ? "▲" : "▼"}</span>
            </button>
            {handlesOpen && (
              <div style={{ marginTop: 14, overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left", fontFamily: "'DM Mono', monospace", fontSize: 9, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: C.muted, padding: "0 10px 8px 0", whiteSpace: "nowrap" }}>Org</th>
                      <th style={{ textAlign: "left", fontFamily: "'DM Mono', monospace", fontSize: 9, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "#0a8fd4", padding: "0 10px 8px", whiteSpace: "nowrap" }}>LinkedIn</th>
                      <th style={{ textAlign: "left", fontFamily: "'DM Mono', monospace", fontSize: 9, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "#4a9fd4", padding: "0 10px 8px", whiteSpace: "nowrap" }}>𝕏 Twitter</th>
                      <th style={{ textAlign: "left", fontFamily: "'DM Mono', monospace", fontSize: 9, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "#e05c9c", padding: "0 10px 8px", whiteSpace: "nowrap" }}>Instagram</th>
                      <th style={{ textAlign: "left", fontFamily: "'DM Mono', monospace", fontSize: 9, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "#e53935", padding: "0 0 8px 10px", whiteSpace: "nowrap" }}>YouTube</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedOrgs.map((org, i) => {
                      const handles = orgHandleOverrides[org] || { twitter: "", instagram: "", youtube: "", linkedin: "" };
                      const rowBg = i % 2 === 0 ? "var(--elevate-1)" : "transparent";
                      const cellInput = (platform: "twitter" | "instagram" | "youtube" | "linkedin", color: string) => (
                        <input
                          value={handles[platform]}
                          onChange={e => setHandle(org, platform, e.target.value)}
                          placeholder="—"
                          style={{
                            background: "var(--elevate-1)",
                            border: `1px solid ${handles[platform] ? `${color}44` : "var(--border-col)"}`,
                            borderRadius: 6, padding: "5px 9px",
                            color: handles[platform] ? color : C.muted,
                            fontFamily: "'DM Mono', monospace", fontSize: 11,
                            outline: "none", width: "100%", minWidth: 120, boxSizing: "border-box",
                          }}
                        />
                      );
                      return (
                        <tr key={org} style={{ background: rowBg }}>
                          <td style={{ padding: "5px 10px 5px 0", fontFamily: "'Space Grotesk', sans-serif", fontSize: 11, color: C.text, whiteSpace: "nowrap", maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis" }}>
                            {org.length > 30 ? org.slice(0, 28) + "…" : org}
                          </td>
                          <td style={{ padding: "5px 10px" }}>{cellInput("linkedin", "#0a8fd4")}</td>
                          <td style={{ padding: "5px 10px" }}>{cellInput("twitter", "#4a9fd4")}</td>
                          <td style={{ padding: "5px 10px" }}>{cellInput("instagram", "#e05c9c")}</td>
                          <td style={{ padding: "5px 0 5px 10px" }}>{cellInput("youtube", "#e53935")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div style={{ marginTop: 10, fontFamily: "'DM Mono', monospace", fontSize: 9, color: "var(--text-muted)" }}>
                  Handles without @ · used by APIdirect.io for LinkedIn ER · X ER · Instagram ER · YouTube subscriber count
                </div>
              </div>
            )}
          </Card>
        </SlideUp>

        {/* ── Generate button ─────────────────────────────────────────── */}
        <SlideUp delay={430}>
          {matchingSaved && (
            <label style={{ display: "flex", alignItems: "flex-start", gap: 10, marginTop: 20, padding: "12px 14px", border: `1px solid ${useSaved ? C.gold : C.border}`, borderRadius: 10, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif", fontSize: 14, color: C.text }}>
              <input type="checkbox" checked={useSaved} onChange={(e) => setUseSaved(e.target.checked)} disabled={running} style={{ marginTop: 3 }} />
              <span>
                <strong>Use saved data</strong> — data from an earlier run for {matchingSaved.dateFrom} to {matchingSaved.dateTo} ({matchingSaved.orgCount} organisations) is saved. Ticking this builds the report from it and fetches nothing again (no APIdirect, Exa, OpenAI or YouTube cost; the summary and actions are still written fresh).
                <span style={{ display: "block", fontSize: 12, color: C.muted, marginTop: 4 }}>It is used with the keywords and questions it was saved with (the report shows them); it is refused, and nothing is spent, only if the organisations differ from when it was saved.</span>
              </span>
            </label>
          )}
          <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
            <button
              onClick={startRun}
              disabled={running}
              className="mo-gen-btn"
              style={{
                flex: 1,
                padding: "16px 0", borderRadius: 12,
                background: "linear-gradient(135deg, var(--accent-amber) 0%, #8b5e15 100%)",
                color: "#fff", fontFamily: "'Space Grotesk', sans-serif",
                fontSize: 18, fontWeight: 600, letterSpacing: "-.01em",
                border: "none", cursor: running ? "not-allowed" : "pointer",
                display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
                position: "relative", overflow: "hidden",
                opacity: running ? 0.7 : 1,
                boxShadow: "0 4px 24px rgba(201,146,42,.35)",
                transition: "transform .2s, box-shadow .2s, opacity .2s",
              }}
            >
              <span className="mo-shine" style={{
                position: "absolute", top: 0, left: "-60%", width: "40%", height: "100%",
                background: "linear-gradient(90deg, transparent, rgba(255,255,255,.18), transparent)",
                transform: "skewX(-20deg)", pointerEvents: "none",
              }} />
              {running ? (
                <>
                  <span style={{ width: 16, height: 16, borderRadius: "50%", border: "2px solid rgba(255,255,255,.3)", borderTopColor: "#fff", display: "inline-block", animation: "ring-spin .7s linear infinite" }} />
                  {isAll ? "Collecting all scopes…" : "Generating Report…"}
                </>
              ) : (
                <>▶&nbsp; {isAll ? "Run All scopes" : "Generate Report"}</>
              )}
            </button>
            {running && (
              <button
                onClick={stopRun}
                disabled={stopping}
                title="Stop report generation"
                style={{
                  padding: "16px 22px", borderRadius: 12,
                  background: "rgba(224,83,83,.1)",
                  color: "#e05353", fontFamily: "'Space Grotesk', sans-serif",
                  fontSize: 16, fontWeight: 600, letterSpacing: "-.01em",
                  border: "1px solid rgba(224,83,83,.35)", cursor: stopping ? "not-allowed" : "pointer",
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                  opacity: stopping ? 0.6 : 1,
                  transition: "background .15s, opacity .2s",
                  whiteSpace: "nowrap",
                }}
              >
                ■&nbsp; {stopping ? "Stopping…" : "Stop"}
              </button>
            )}
          </div>
        </SlideUp>

        {/* Trend status */}
        {trendStatus && (
          <div style={{ marginTop: 10, fontFamily: "'DM Mono', monospace", fontSize: 15, padding: "7px 14px", background: "var(--elevate-1)", border: `1px solid ${trendStatus.ok ? "rgba(76,175,116,.3)" : C.border}`, borderRadius: 8, color: trendStatus.ok ? C.green : C.muted }}>
            {trendStatus.text}
          </div>
        )}

        {/* ── Progress + animated loading screen ─────────────────────── */}
        {running && (
          <div style={{ marginTop: 18 }}>
            {/* Progress bar */}
            <div style={{ height: 3, background: "var(--border-col)", borderRadius: 2, marginBottom: 4, overflow: "hidden" }}>
              <div style={{ height: "100%", background: "linear-gradient(90deg, var(--accent-amber), var(--accent-green))", borderRadius: 2, width: `${progress}%`, transition: "width .5s cubic-bezier(.22,1,.36,1)" }} />
            </div>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: C.gold, textAlign: "right", marginBottom: 10 }}>{progress}%</div>

            {/* Loading card */}
            <div style={{
              background: "var(--elevate-1)", border: `1px solid ${C.border}`,
              borderRadius: 16, padding: "44px 40px 36px",
              display: "flex", flexDirection: "column", alignItems: "center",
              gap: 28, minHeight: 260, position: "relative", overflow: "hidden",
            }}>
              {/* Subtle background glow */}
              <div style={{
                position: "absolute", width: 320, height: 320, borderRadius: "50%", pointerEvents: "none",
                background: "radial-gradient(circle, rgba(201,146,42,.06) 0%, transparent 70%)",
                filter: "blur(40px)", top: "50%", left: "50%", transform: "translate(-50%,-50%)",
              }} />

              {/* Orbital loader */}
              <div style={{ position: "relative", width: 56, height: 56, flexShrink: 0 }}>
                <div style={{
                  position: "absolute", inset: 0, borderRadius: "50%",
                  border: "2px solid transparent",
                  borderTopColor: "var(--accent-amber)",
                  borderRightColor: "rgba(201,146,42,.3)",
                  animation: "loader-orbit 1.4s linear infinite",
                }} />
                <div style={{
                  position: "absolute", inset: 8, borderRadius: "50%",
                  border: "1.5px solid transparent",
                  borderTopColor: "var(--accent-green)",
                  borderLeftColor: "rgba(76,175,116,.3)",
                  animation: "loader-inner 1.8s linear infinite",
                }} />
                <div style={{
                  position: "absolute", inset: "50%", transform: "translate(-50%,-50%)",
                  width: 8, height: 8, borderRadius: "50%",
                  background: "var(--accent-amber)",
                  boxShadow: "0 0 10px var(--accent-amber)",
                }} />
              </div>

              {/* Phase label */}
              <div style={{
                fontFamily: "'DM Mono', monospace", fontSize: 11,
                fontWeight: 600, letterSpacing: ".18em", textTransform: "uppercase",
                color: "var(--accent-amber)", opacity: 0.85,
                animation: "phase-pulse 2s ease-in-out infinite",
              }}>
                {detectPhase(logs)}
              </div>

              {/* Quote */}
              <div style={{
                textAlign: "center", maxWidth: 520,
                animation: "quote-fade 4.2s ease-in-out infinite",
              } as React.CSSProperties} key={quoteIdx}>
                <p style={{
                  fontSize: 20, fontWeight: 600, lineHeight: 1.5,
                  color: "var(--text-main)", margin: "0 0 10px",
                  fontFamily: "'Space Grotesk', sans-serif",
                  letterSpacing: "-.01em",
                }}>
                  "{LOADING_QUOTES[quoteIdx].text}"
                </p>
                <p style={{
                  fontSize: 12, color: "var(--text-muted)",
                  fontFamily: "'DM Mono', monospace",
                  margin: 0, letterSpacing: ".06em",
                }}>
                  — {LOADING_QUOTES[quoteIdx].author}
                </p>
              </div>

              {/* Dot trail */}
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {LOADING_QUOTES.map((_, i) => (
                  <div key={i} style={{
                    width: i === quoteIdx ? 18 : 5,
                    height: 4, borderRadius: 2,
                    background: i === quoteIdx ? "var(--accent-amber)" : "var(--border-col)",
                    transition: "all .4s cubic-bezier(.22,1,.36,1)",
                  }} />
                ))}
              </div>
            </div>
          </div>
        )}
        {/* Hidden log ref for auto-scroll */}
        <div ref={logBoxRef} style={{ display: "none" }} />

        {/* ── Results ─────────────────────────────────────────────────── */}
        {result && result.interactiveName && (
          <div style={{ background: "rgba(76,175,116,.06)", border: "1px solid rgba(76,175,116,.25)", borderRadius: 12, padding: 20, marginTop: 18 }}>
            <div style={{ fontSize: 18, fontWeight: 600, color: C.green, marginBottom: 10, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span>{result.htmlName ? "✓ Report and Interactive data published" : "✓ Published to Interactive"}</span>
              {result.costInr != null && (
                <span style={{ fontSize: 18, fontWeight: 500, fontFamily: "'DM Mono', monospace", color: C.gold }}>₹{result.costInr.toFixed(2)}</span>
              )}
            </div>
            <div style={{ fontSize: 14, color: C.muted, fontFamily: "'DM Mono', monospace", marginBottom: 14, wordBreak: "break-all" }}>{result.htmlName || result.interactiveName}</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              {result.htmlName && (
                <>
                  {/* the long report is the Client View layout already; it is stored in the Reports tab */}
                  <a
                    href={`/api/view/${encodeURIComponent(result.htmlName)}`}
                    target="_blank" rel="noopener"
                    style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "8px 16px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer", textDecoration: "none", background: "rgba(76,175,116,.15)", color: C.green, border: `1px solid rgba(76,175,116,.35)`, fontFamily: "'Space Grotesk', sans-serif" }}
                  >👁 View report</a>
                  <a
                    href={`/api/download/${encodeURIComponent(result.htmlName)}`}
                    download={result.htmlName}
                    style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "8px 16px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer", textDecoration: "none", background: C.green, color: C.bg, fontFamily: "'Space Grotesk', sans-serif", border: "none" }}
                  >⬇ Report</a>
                </>
              )}
              <button
                type="button"
                onClick={() => setActiveTab("interactive")}
                style={{ padding: "8px 16px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif", background: C.gold, color: "var(--bg-app)", border: `1px solid ${C.gold}` }}
              >Open in Interactive</button>
            </div>
          </div>
        )}
        {result && !result.interactiveName && (
          <div style={{ background: "rgba(76,175,116,.06)", border: "1px solid rgba(76,175,116,.25)", borderRadius: 12, padding: 20, marginTop: 18 }}>
            <div style={{ fontSize: 18, fontWeight: 600, color: C.green, marginBottom: 14, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span>✓ Report ready</span>
              {result.costInr != null && (
                <span style={{ fontSize: 18, fontWeight: 500, fontFamily: "'DM Mono', monospace", color: C.gold }}>₹{result.costInr.toFixed(2)}</span>
              )}
            </div>
            {reportTypeOfName(result.htmlName) !== "full" ? (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <a
                  href={`/api/view/${encodeURIComponent(result.htmlName)}`}
                  target="_blank" rel="noopener"
                  style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 20px", borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: "pointer", textDecoration: "none", background: "rgba(76,175,116,.15)", color: C.green, border: `1px solid rgba(76,175,116,.35)`, fontFamily: "'Space Grotesk', sans-serif" }}
                >👁 View</a>
                <a
                  href={`/api/download/${encodeURIComponent(result.htmlName)}`}
                  download={result.htmlName}
                  style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 20px", borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: "pointer", textDecoration: "none", background: C.green, color: C.bg, fontFamily: "'Space Grotesk', sans-serif", border: "none" }}
                >⬇ {REPORT_TYPE_LABELS[reportTypeOfName(result.htmlName)]}</a>
              </div>
            ) : (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              {/* Open in the browser, no download */}
              <a
                href={`/api/view/${encodeURIComponent(result.htmlName)}?view=client`}
                target="_blank" rel="noopener"
                style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 20px", borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: "pointer", textDecoration: "none", background: "rgba(76,175,116,.15)", color: C.green, border: `1px solid rgba(76,175,116,.35)`, fontFamily: "'Space Grotesk', sans-serif" }}
              >👁 View Client View</a>
              <a
                href={`/api/view/${encodeURIComponent(result.htmlName)}`}
                target="_blank" rel="noopener"
                style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 20px", borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: "pointer", textDecoration: "none", background: "rgba(76,175,116,.15)", color: C.green, border: `1px solid rgba(76,175,116,.35)`, fontFamily: "'Space Grotesk', sans-serif" }}
              >👁 View Restricted</a>
              {/* Client View report (strips Action Matrix) */}
              <button
                onClick={() => downloadClientReport(result.htmlName)}
                style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 20px", borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: "pointer", textDecoration: "none", background: C.green, color: C.bg, fontFamily: "'Space Grotesk', sans-serif", border: "none" }}
              >⬇ Client View</button>
              {/* Restricted report (includes Action Matrix) */}
              <a
                href={`/api/download/${encodeURIComponent(result.htmlName)}`}
                download={result.htmlName.replace(/\.html$/i, "-restricted.html")}
                style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 20px", borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: "pointer", textDecoration: "none", background: "rgba(76,175,116,.15)", color: C.green, border: `1px solid rgba(76,175,116,.35)`, fontFamily: "'Space Grotesk', sans-serif" }}
              >⬇ Restricted</a>
            </div>
            )}
            {reportTypeOfName(result.htmlName) === "full" && (
            <div style={{ fontSize: 10, color: C.muted, marginTop: 8, fontFamily: "'DM Mono', monospace" }}>
              Client View excludes AI Executive Summary &amp; Action Matrix · Restricted includes everything
            </div>
            )}
          </div>
        )}

        </div>)}

        {/* ── Reports tab ─────────────────────────────────────────────── */}
        {activeTab === "reports" && (
          <div style={{ paddingTop: 40 }}>
            <SlideUp delay={40}>
              <div style={{ marginBottom: 28 }}>
                <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: ".2em", textTransform: "uppercase", color: C.gold, marginBottom: 10 }}>
                  Reports
                </div>
                <h2 style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 36, fontWeight: 700, letterSpacing: "-.02em", color: C.textHi, margin: 0 }}>
                  Previous Reports
                </h2>
                <p style={{ fontSize: 15, color: C.muted, marginTop: 6 }}>
                  All generated reports, most recent first.
                </p>
              </div>
            </SlideUp>

            {prevReports.length === 0 ? (
              <SlideUp delay={80}>
                <div style={{
                  textAlign: "center", padding: "60px 0",
                  background: C.surface, border: `1px solid ${C.border}`,
                  borderRadius: 14,
                }}>
                  <div style={{ fontSize: 36, marginBottom: 12 }}>📭</div>
                  <div style={{ fontSize: 18, color: C.muted }}>No reports yet — generate one from the Dashboard tab.</div>
                </div>
              </SlideUp>
            ) : (
              <SlideUp delay={80}>
                {(() => {
                  const counts = typeCounts(prevReports, reportFilters.month);
                  const months = monthOptions(prevReports, reportFilters.type);
                  const shown = applyReportFilters(prevReports, reportFilters);
                  const selectStyle: React.CSSProperties = { ...inputStyle, fontSize: 14, padding: "6px 10px", width: "auto", cursor: "pointer" };
                  const labelStyle: React.CSSProperties = { fontSize: 10, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--text-muted)", fontFamily: "'DM Mono', monospace", marginBottom: 4 };
                  return (
                    <>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
                        {(["all", "full", "benchmark", "snapshot"] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setReportFilters({ ...reportFilters, type: t })}
                            style={{
                              padding: "6px 14px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer",
                              fontFamily: "'Space Grotesk', sans-serif",
                              background: reportFilters.type === t ? C.gold : "transparent",
                              color: reportFilters.type === t ? "var(--bg-app)" : C.muted,
                              border: `1px solid ${reportFilters.type === t ? C.gold : C.border}`,
                            }}
                          >{t === "all" ? "All" : REPORT_TYPE_LABELS[t]} · {counts[t]}</button>
                        ))}
                      </div>
                      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 14 }}>
                        <div>
                          <div style={labelStyle}>Month generated</div>
                          <select
                            value={reportFilters.month}
                            onChange={(e) => setReportFilters({ ...reportFilters, month: e.target.value })}
                            style={selectStyle}
                          >
                            <option value="all">All months</option>
                            {months.map((m) => <option key={m.key} value={m.key}>{m.label} · {m.count}</option>)}
                          </select>
                        </div>
                        <div>
                          <div style={labelStyle}>Sort</div>
                          <select
                            value={reportFilters.sort}
                            onChange={(e) => setReportFilters({ ...reportFilters, sort: e.target.value as ReportFilters["sort"] })}
                            style={selectStyle}
                          >
                            <option value="newest">Latest first</option>
                            <option value="oldest">Oldest first</option>
                          </select>
                        </div>
                        <div style={{ fontSize: 12, color: C.muted, fontFamily: "'DM Mono', monospace", paddingBottom: 8 }}>
                          Showing {shown.length} of {prevReports.length}
                        </div>
                        {!isDefaultFilters(reportFilters) && (
                          <button
                            type="button"
                            onClick={() => setReportFilters(DEFAULT_REPORT_FILTERS)}
                            style={{ background: "transparent", color: C.gold, border: "none", cursor: "pointer", fontSize: 13, fontWeight: 600, fontFamily: "'Space Grotesk', sans-serif", paddingBottom: 6, textDecoration: "underline" }}
                          >Clear filters</button>
                        )}
                      </div>
                      {shown.length === 0 && (
                        <div style={{ textAlign: "center", padding: "36px 0", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, color: C.muted, fontSize: 16 }}>
                          No reports match these filters.
                        </div>
                      )}
                    </>
                  );
                })()}
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {applyReportFilters(prevReports, reportFilters).map((f, i) => (
                    <div key={f.name} style={{
                      display: "flex", alignItems: "center", justifyContent: "space-between",
                      padding: "14px 18px",
                      background: C.surface, border: `1px solid ${C.border}`,
                      borderRadius: 12, fontSize: 15,
                      transition: "border-color .2s",
                      animationDelay: `${i * 40}ms`,
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 0 }}>
                        <span style={{ fontSize: 28, flexShrink: 0 }}>📄</span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ color: C.text, fontFamily: "'DM Mono', monospace", fontSize: 18, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {f.name}
                            {reportTypeOfName(f.name) !== "full" && (
                              <span style={{ marginLeft: 10, background: "var(--elevate-2)", color: C.gold, border: `1px solid ${C.border}`, borderRadius: 4, padding: "1px 7px", fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", verticalAlign: "middle" }}>
                                {REPORT_TYPE_LABELS[reportTypeOfName(f.name)]}
                              </span>
                            )}
                          </div>
                          <div style={{ color: C.muted, fontFamily: "'DM Mono', monospace", fontSize: 10, marginTop: 3 }}>
                            {f.size} KB · {f.mtime}{reportTypeOfName(f.name) !== "full" && f.costInr ? ` · ₹${Number(f.costInr).toFixed(2)}` : ""}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexShrink: 0, marginLeft: 16 }}>
                        {f.name.endsWith(".html") && (
                          <a
                            href={`/api/view/${encodeURIComponent(f.name)}`}
                            target="_blank" rel="noopener"
                            title="Open this report in a new tab"
                            style={{
                              padding: "7px 14px", borderRadius: 8,
                              background: "rgba(76,175,116,.12)", color: C.green,
                              border: `1px solid rgba(76,175,116,.25)`,
                              fontSize: 18, fontWeight: 600, textDecoration: "none",
                              fontFamily: "'Space Grotesk', sans-serif",
                            }}
                          >👁 View</a>
                        )}
                        {f.name.endsWith(".html") && reportTypeOfName(f.name) === "full" && (
                          <a
                            href={`/api/view/${encodeURIComponent(f.name)}?view=client`}
                            target="_blank" rel="noopener"
                            title="Open the Client View in a new tab"
                            style={{
                              padding: "7px 14px", borderRadius: 8,
                              background: "rgba(76,175,116,.12)", color: C.green,
                              border: `1px solid rgba(76,175,116,.25)`,
                              fontSize: 18, fontWeight: 600, textDecoration: "none",
                              fontFamily: "'Space Grotesk', sans-serif",
                            }}
                          >👁 Client view</a>
                        )}
                        {f.name.endsWith(".html") && (
                          <button
                            onClick={() => emailReport(f.name)}
                            style={{
                              padding: "7px 14px", borderRadius: 8,
                              background: "rgba(61,142,240,.12)", color: "#3d8ef0",
                              border: "1px solid rgba(61,142,240,.25)",
                              fontSize: 18, fontWeight: 600, cursor: "pointer",
                              fontFamily: "'Space Grotesk', sans-serif",
                            }}
                          >✉ Email</button>
                        )}
                        {f.name.endsWith(".html") && reportTypeOfName(f.name) === "full" && (
                          <button
                            onClick={() => openDerive(f.name)}
                            style={{
                              padding: "7px 14px", borderRadius: 8,
                              background: "rgba(201,146,42,.12)", color: C.gold,
                              border: `1px solid rgba(201,146,42,.25)`,
                              fontSize: 18, fontWeight: 600, cursor: "pointer",
                              fontFamily: "'Space Grotesk', sans-serif",
                            }}
                          >◧ Benchmark / Snapshot</button>
                        )}
                        {f.name.endsWith(".html") && reportTypeOfName(f.name) === "full" && (
                          <button
                            onClick={() => downloadClientReport(f.name)}
                            style={{
                              padding: "7px 14px", borderRadius: 8,
                              background: "rgba(76,175,116,.12)", color: C.green,
                              border: `1px solid rgba(76,175,116,.25)`,
                              fontSize: 18, fontWeight: 600, cursor: "pointer",
                              fontFamily: "'Space Grotesk', sans-serif",
                            }}
                          >⬇ Client View</button>
                        )}
                        <a
                          href={`/api/download/${encodeURIComponent(f.name)}`}
                          download={reportTypeOfName(f.name) === "full" ? f.name.replace(/\.html$/i, "-restricted.html") : f.name}
                          style={{
                            padding: "7px 14px", borderRadius: 8,
                            background: "rgba(201,146,42,.12)", color: C.gold,
                            border: `1px solid rgba(201,146,42,.25)`,
                            fontSize: 18, fontWeight: 600, textDecoration: "none",
                            fontFamily: "'Space Grotesk', sans-serif",
                          }}
                        >{reportTypeOfName(f.name) === "full" ? "⬇ Restricted" : "⬇ Download"}</a>
                        {user?.role === "admin" && f.name.endsWith(".html") && (
                          <button
                            onClick={() => confirmDeleteReport(f.name)}
                            title="Delete this report"
                            style={{
                              padding: "7px 14px", borderRadius: 8,
                              background: "rgba(224,92,92,.10)", color: "#e05c5c",
                              border: "1px solid rgba(224,92,92,.35)",
                              fontSize: 18, fontWeight: 600, cursor: "pointer",
                              fontFamily: "'Space Grotesk', sans-serif",
                            }}
                          >🗑 Delete</button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </SlideUp>
            )}
          </div>
        )}

        {/* ── Interactive tab: every post of a period, sorted into scopes, explorable ── */}
        {activeTab === "interactive" && <InteractiveReports />}

        {/* ── Trends tab ──────────────────────────────────────────────── */}
        {activeTab === "trends" && (
          <div style={{ paddingTop: 40 }}>
            <SlideUp delay={40}>
              <div style={{ marginBottom: 28, display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: ".2em", textTransform: "uppercase", color: C.gold, marginBottom: 10 }}>
                    Trends
                  </div>
                  <h2 style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 36, fontWeight: 700, letterSpacing: "-.02em", color: C.textHi, margin: 0 }}>
                    Share of Voice and Counts Over Time
                  </h2>
                  <p style={{ fontSize: 15, color: C.muted, marginTop: 6 }}>
                    Total share of voice and the real counts behind it, for each report period, plotted by organisation.
                  </p>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  {trendSubjects.length > 1 && (
                    <div style={{ display: "flex", gap: 6, marginRight: 10, paddingRight: 10, borderRight: `1px solid ${C.border}` }}>
                      {trendSubjects.map((s) => (
                        <button
                          key={s}
                          onClick={() => { setTrendSubject(s); setFocusedTrendOrgs([]); if (s === "All" && trendMetric === "mentions") setTrendMetric("sov"); }}
                          style={{
                            padding: "7px 14px", borderRadius: 8,
                            background: trendSubjectActive === s ? "var(--elevate-2)" : "transparent",
                            color: trendSubjectActive === s ? "var(--text-main)" : C.muted,
                            border: `1px solid ${trendSubjectActive === s ? "var(--text-main)" : C.border}`,
                            fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif",
                          }}
                        >{TREND_SUBJECT_LABELS[s] ?? s}</button>
                      ))}
                    </div>
                  )}
                  {trendMetricsShown.map((m, mi) => (
                    <span key={m.key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {(mi === 0 || trendMetricsShown[mi - 1].group !== m.group) && (
                      <span style={{ fontSize: 12.5, color: C.muted, textTransform: "uppercase", letterSpacing: ".08em", marginLeft: mi === 0 ? 0 : 10, paddingLeft: mi === 0 ? 0 : 12, borderLeft: mi === 0 ? "none" : `1px solid ${C.border}` }}>{m.group}</span>
                    )}
                    <button
                      onClick={() => setTrendMetric(m.key)}
                      title={trendNoteOf(m)}
                      style={{
                        padding: "7px 14px", borderRadius: 8,
                        background: trendMetric === m.key ? "rgba(201,146,42,.15)" : "transparent",
                        color: trendMetric === m.key ? C.gold : C.muted,
                        border: `1px solid ${trendMetric === m.key ? "rgba(201,146,42,.35)" : C.border}`,
                        fontSize: 14, fontWeight: 600, cursor: "pointer",
                        fontFamily: "'Space Grotesk', sans-serif",
                        transition: "background .2s, color .2s, border-color .2s",
                      }}
                    >{m.label}</button>
                    </span>
                  ))}
                </div>
              </div>
              {trendMetric === "posts" && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
                  <span style={{ fontSize: 13.5, color: C.muted, marginRight: 6 }}>Platform:</span>
                  {TREND_PLATFORMS.map((pl) => (
                    <button
                      key={pl.key}
                      onClick={() => setTrendPlatform(pl.key)}
                      style={{
                        padding: "5px 12px", borderRadius: 8,
                        background: trendPlatform === pl.key ? "var(--elevate-2)" : "transparent",
                        color: trendPlatform === pl.key ? "var(--text-main)" : C.muted,
                        border: `1px solid ${trendPlatform === pl.key ? "var(--text-main)" : C.border}`,
                        fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif",
                      }}
                    >{pl.label}</button>
                  ))}
                </div>
              )}
              {trendKinds.length > 0 && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
                  <span style={{ fontSize: 13.5, color: C.muted, marginRight: 6 }}>Report length:</span>
                  {trendKinds.map((k) => (
                    <button
                      key={k}
                      onClick={() => { setTrendKind(k); setFocusedTrendOrgs([]); }}
                      style={{
                        padding: "5px 12px", borderRadius: 8,
                        background: trendKindActive === k ? "var(--elevate-2)" : "transparent",
                        color: trendKindActive === k ? "var(--text-main)" : C.muted,
                        border: `1px solid ${trendKindActive === k ? "var(--text-main)" : C.border}`,
                        fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif",
                      }}
                    >{TREND_KIND_LABELS[k]}</button>
                  ))}
                  <span style={{ fontSize: 13.5, color: C.muted, marginLeft: 6 }}>Each chart compares reports of the same length, so the periods never overlap.</span>
                </div>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "6px 28px", marginBottom: 24 }}>
                {trendMetricsShown.map((m) => (
                  <div key={m.key} style={{ fontSize: 13.5, lineHeight: 1.45, color: trendMetric === m.key ? C.textHi : C.muted }}>
                    <span style={{ fontWeight: 600, color: trendMetric === m.key ? C.gold : C.muted }}>{m.label}</span>{"alias" in m ? ` (${m.alias})` : ""} — {trendNoteOf(m)}
                  </div>
                ))}
              </div>
              {!trendAll && (
                <div style={{ fontSize: 13.5, lineHeight: 1.45, color: C.muted, marginBottom: 20, padding: "8px 12px", border: `1px solid ${C.border}`, borderRadius: 8 }}>
                  {trendSubjectActive === "AQ" ? "Air quality uses labelled All-Scope data where available, with older subject reports as a fallback." : "This chart uses only the matching subject in each All-Scope Interactive dataset."} Missing complete weeks are derived from dated records in saved multiweek datasets. Press and TV counts reflect stored real articles. All-Scope datasets do not include LLM measurements.
                </div>
              )}
              {trendAll && (
                <div style={{ fontSize: 13.5, lineHeight: 1.45, color: C.muted, marginBottom: 20, padding: "8px 12px", border: `1px solid ${C.border}`, borderRadius: 8 }}>
                  <strong style={{ color: C.textHi }}>All scopes</strong> counts every post of the week, whatever its subject (air quality, climate, sustainability or other), from the Interactive weeks. Press and TV counts use real articles stored in each dataset; coverage depends on the period.
                </div>
              )}
            </SlideUp>

            {trendsLoading ? (
              <SlideUp delay={80}>
                <div style={{ textAlign: "center", padding: "60px 0", color: C.muted, fontSize: 16 }}>Loading trend data…</div>
              </SlideUp>
            ) : trendOfSubject.length === 0 ? (
              <SlideUp delay={80}>
                <div style={{
                  textAlign: "center", padding: "60px 0",
                  background: C.surface, border: `1px solid ${C.border}`,
                  borderRadius: 14,
                }}>
                  <div style={{ fontSize: 36, marginBottom: 12 }}>📈</div>
                  <div style={{ fontSize: 18, color: C.muted }}>
                    {trendReports.length === 0
                      ? "No trend data yet — generate a report to start tracking."
                      : trendAll
                        ? "No all-scope weeks yet — an Interactive week appears here once it is published."
                        : `No ${TREND_SUBJECT_LABELS[trendSubjectActive] ?? trendSubjectActive} reports yet — generate one to start tracking.`}
                  </div>
                </div>
              </SlideUp>
            ) : (
              <SlideUp delay={80}>
                <Card style={{ padding: "24px 20px 12px" }}>
                  <div className="trend-chart" ref={setTrendBox} style={{ width: "100%", height: trendTurn ? 420 : 380 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={trendChartData} margin={{ top: 12, right: trendTurn ? 32 : 60, left: trendTurn ? 40 : 16, bottom: 8 }} onClick={(e: any) => { if (!e || !e.activePayload) setFocusedTrendOrgs([]); }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
                        <XAxis
                          dataKey="key"
                          tick={(tp: any) => <TrendXTick {...tp} labels={trendLabels} turn={trendTurn} />}
                          axisLine={{ stroke: C.border }} tickLine={false} interval={trendChartData.length > 24 ? "preserveStartEnd" : 0} height={trendTurn ? 82 : 30}
                        />
                        <YAxis domain={[0, "auto"]} allowDecimals={false} tick={{ fill: "var(--text-sub)", fontSize: 12, fontFamily: "'DM Mono', monospace" }} axisLine={{ stroke: C.border }} tickLine={false} width={48} />
                        <Tooltip content={<TrendTooltip selected={focusedSet} labels={trendLongLabels} colorOf={trendColorOf} scores={trendScoresByKey} metric={{ label: TREND_METRICS.find((m) => m.key === trendMetric)?.label ?? "", unit: TREND_METRICS.find((m) => m.key === trendMetric)?.unit ?? "" }} ranked={trendRanked} />} cursor={{ stroke: "var(--text-dim)", strokeDasharray: "3 3" }} />
                        {trendOrgs.map((org) => {
                          const isFocus = focusedSet.has(org), dim = focusedSet.size > 0 && !isFocus;
                          const color = trendColorOf(org);
                          const grey = "var(--text-dim)";
                          return (
                            <Line
                              key={org}
                              type="monotone"
                              dataKey={org}
                              stroke={dim ? grey : color}
                              strokeOpacity={dim ? 0.28 : 1}
                              strokeWidth={isFocus ? 3.5 : dim ? 1.5 : 2}
                              dot={{ r: isFocus ? 5 : dim ? 2 : 3, fill: dim ? grey : color, stroke: isFocus ? "var(--bg-card)" : dim ? grey : color, strokeWidth: isFocus ? 2 : 1, opacity: dim ? 0.35 : 1 }}
                              activeDot={{ r: isFocus ? 7 : dim ? 3 : 5 }}
                              connectNulls
                              onClick={() => toggleTrendOrg(org)}
                              isAnimationActive={false}
                            />
                          );
                        })}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  {trendNoCounts.length > 0 && (
                    <div style={{ fontSize: 13, color: "var(--text-sub)", padding: "8px 4px 0" }}>
                      No count was stored for {trendNoCounts.join(", ")} (those reports were made before counts were kept). They are left out of the chart, not plotted as 0.
                    </div>
                  )}
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 4px 0", flexWrap: "wrap" }}>
                    <div style={{ fontSize: 13, color: "var(--text-sub)" }}>
                      {focusedSet.size ? <>Showing {[...focusedSet].map((o, i) => <span key={o}>{i > 0 ? ", " : ""}<strong style={{ color: trendColorOf(o) }}>{o}</strong></span>)}; the other organisations are greyed out. Click a name again to deselect it.</> : "Select one or more organisations (a name below, or its line) to focus on them. Hover for the absolute numbers."}
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <div role="group" aria-label="Order of the hover list" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--text-sub)" }}>
                        Hover list:
                        {([[false, "Chart order"], [true, "Highest first"]] as const).map(([v, label]) => (
                          <button
                            key={label}
                            onClick={() => setTrendRanked(v)}
                            aria-pressed={trendRanked === v}
                            style={{
                              padding: "5px 12px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif",
                              background: trendRanked === v ? "var(--elevate-2)" : "transparent",
                              color: trendRanked === v ? "var(--text-main)" : "var(--text-sub)",
                              border: `1px solid ${trendRanked === v ? "var(--text-main)" : C.border}`,
                            }}
                          >{label}</button>
                        ))}
                      </div>
                      {focusedSet.size > 0 && (
                        <button
                          onClick={() => setFocusedTrendOrgs([])}
                          style={{ padding: "5px 12px", borderRadius: 8, background: "transparent", color: "var(--text-main)", border: `1px solid ${C.border}`, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "'Space Grotesk', sans-serif" }}
                        >Show all</button>
                      )}
                    </div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "12px 4px 16px" }}>
                    {trendOrgs.map((org) => {
                      const selected = focusedSet.has(org), dim = focusedSet.size > 0 && !selected;
                      const color = trendColorOf(org);
                      return (
                        <button
                          key={org}
                          onClick={() => toggleTrendOrg(org)}
                          aria-pressed={selected}
                          style={{
                            display: "flex", alignItems: "center", gap: 6,
                            padding: "5px 10px", borderRadius: 20,
                            background: selected ? "var(--elevate-2)" : "var(--elevate-1)",
                            border: `1px solid ${selected ? color : C.border}`,
                            boxShadow: selected ? `0 0 0 2px ${color}33` : "none",
                            color: dim ? "var(--text-sub)" : "var(--text-main)",
                            opacity: dim ? 0.55 : 1,
                            fontSize: 13, fontWeight: selected ? 700 : 400, cursor: "pointer",
                            fontFamily: "'Space Grotesk', sans-serif",
                            transition: "opacity .3s ease, border-color .3s ease, box-shadow .3s ease, background .3s ease",
                          }}
                        >
                          <span style={{ width: 8, height: 8, borderRadius: "50%", background: dim ? "var(--text-dim)" : color, flexShrink: 0, transition: "background .35s ease" }} />
                          {org}
                        </button>
                      );
                    })}
                  </div>
                </Card>
              </SlideUp>
            )}
          </div>
        )}

        {/* ── Scheduler tab ───────────────────────────────────────────── */}
        {activeTab === "scheduler" && (
          <div style={{ paddingTop: 40 }}>
            <SlideUp delay={40}>
              <div style={{ marginBottom: 28, display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: ".2em", textTransform: "uppercase", color: C.gold, marginBottom: 10 }}>
                    Scheduler
                  </div>
                  <h2 style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 36, fontWeight: 700, letterSpacing: "-.02em", color: C.textHi, margin: 0 }}>
                    Weekly Reports
                  </h2>
                  <p style={{ fontSize: 15, color: C.muted, marginTop: 6 }}>
                    Auto-generates every Monday for the week just ended (Mon 00:00 – Sun 23:59 IST) and emails the result.
                  </p>
                </div>
                {scheduleFormOpen === null && (
                  <button
                    onClick={openNewScheduleForm}
                    style={{
                      padding: "10px 18px", borderRadius: 10,
                      background: "linear-gradient(135deg, var(--accent-amber) 0%, #8b5e15 100%)",
                      color: "#fff", border: "none", cursor: "pointer",
                      fontSize: 15, fontWeight: 600, fontFamily: "'Space Grotesk', sans-serif",
                    }}
                  >+ New Schedule</button>
                )}
              </div>
            </SlideUp>

            {scheduleFormOpen !== null && (
              <SlideUp delay={60}>
                <Card style={{ marginBottom: 24 }}>
                  <div style={{ fontSize: 18, fontWeight: 600, color: C.text, marginBottom: 16 }}>
                    {scheduleFormOpen === "new" ? "New weekly schedule" : "Edit schedule"}
                  </div>

                  <div style={{ marginBottom: 14 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                      <label style={{ fontSize: 13, color: C.muted, textTransform: "uppercase", letterSpacing: ".08em" }}>Organisations</label>
                      <button
                        onClick={scheduleFormOrgs.length === allOrgs.length ? deselectAllScheduleOrgs : selectAllScheduleOrgs}
                        style={{
                          fontFamily: "'DM Mono', monospace", fontSize: 13,
                          padding: "3px 10px", borderRadius: 6, cursor: "pointer",
                          background: "rgba(76,175,116,.1)", color: "var(--accent-green)",
                          border: `1px solid rgba(76,175,116,.25)`,
                        }}
                      >
                        {scheduleFormOrgs.length === allOrgs.length ? "Deselect All" : `Select All (${allOrgs.length})`}
                      </button>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 6, maxHeight: 200, overflowY: "auto", padding: 10, background: "var(--elevate-1)", borderRadius: 8, border: `1px solid ${C.border}` }}>
                      {allOrgs.map((org) => (
                        <label key={org} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 14, color: C.text, cursor: "pointer" }}>
                          <input type="checkbox" checked={scheduleFormOrgs.includes(org)} onChange={() => toggleScheduleFormOrg(org)} />
                          {org}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
                    <div>
                      <label style={{ display: "block", fontSize: 13, color: C.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: ".08em" }}>Client name</label>
                      <input value={scheduleFormClientName} onChange={(e) => setScheduleFormClientName(e.target.value)} placeholder="Chetan Bhattacharji" style={inputStyle} />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: 13, color: C.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: ".08em" }}>Label <span style={{ opacity: .6 }}>(optional)</span></label>
                      <input value={scheduleFormLabel} onChange={(e) => setScheduleFormLabel(e.target.value)} placeholder="Defaults to client name" style={inputStyle} />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: 13, color: C.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: ".08em" }}>Recipient email</label>
                      <input value={scheduleFormEmail} onChange={(e) => setScheduleFormEmail(e.target.value)} placeholder="client@example.com" style={inputStyle} />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: 13, color: C.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: ".08em" }}>Run time (Mondays, IST)</label>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <select value={scheduleFormHour} onChange={(e) => setScheduleFormHour(Number(e.target.value))} style={{ ...inputStyle, width: "auto" }}>
                          {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}</option>)}
                        </select>
                        <span style={{ color: C.muted }}>:</span>
                        <select value={scheduleFormMinute} onChange={(e) => setScheduleFormMinute(Number(e.target.value))} style={{ ...inputStyle, width: "auto" }}>
                          {[0, 15, 30, 45].map((m) => <option key={m} value={m}>{String(m).padStart(2, "0")}</option>)}
                        </select>
                        <span style={{ fontSize: 13, color: C.muted }}>{formatIstTime(scheduleFormHour, scheduleFormMinute)}</span>
                      </div>
                    </div>
                  </div>

                  <div style={{ marginBottom: 18 }}>
                    <label style={{ display: "block", fontSize: 13, color: C.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: ".08em" }}>Scope keywords <span style={{ opacity: .6 }}>(optional, comma-separated)</span></label>
                    <input value={scheduleFormScope} onChange={(e) => setScheduleFormScope(e.target.value)} placeholder="Leave blank for the default AQ keyword set" style={inputStyle} />
                  </div>

                  <div style={{ display: "flex", gap: 10 }}>
                    <button
                      onClick={saveSchedule}
                      disabled={scheduleSaving}
                      style={{
                        padding: "9px 20px", borderRadius: 8,
                        background: "linear-gradient(135deg, var(--accent-amber) 0%, #8b5e15 100%)",
                        color: "#fff", border: "none", cursor: scheduleSaving ? "not-allowed" : "pointer",
                        opacity: scheduleSaving ? .7 : 1,
                        fontSize: 15, fontWeight: 600, fontFamily: "'Space Grotesk', sans-serif",
                      }}
                    >{scheduleSaving ? "Saving…" : "Save schedule"}</button>
                    <button
                      onClick={() => setScheduleFormOpen(null)}
                      style={{
                        padding: "9px 20px", borderRadius: 8,
                        background: "transparent", color: C.muted, border: `1px solid ${C.border}`,
                        cursor: "pointer", fontSize: 15, fontFamily: "'Space Grotesk', sans-serif",
                      }}
                    >Cancel</button>
                  </div>
                </Card>
              </SlideUp>
            )}

            {schedulesLoading ? (
              <SlideUp delay={80}>
                <div style={{ textAlign: "center", padding: "60px 0", color: C.muted, fontSize: 16 }}>Loading schedules…</div>
              </SlideUp>
            ) : schedules.length === 0 && scheduleFormOpen === null ? (
              <SlideUp delay={80}>
                <div style={{
                  textAlign: "center", padding: "60px 0",
                  background: C.surface, border: `1px solid ${C.border}`,
                  borderRadius: 14,
                }}>
                  <div style={{ fontSize: 36, marginBottom: 12 }}>🗓️</div>
                  <div style={{ fontSize: 18, color: C.muted }}>No weekly schedules yet — create one to put report generation on autopilot.</div>
                </div>
              </SlideUp>
            ) : (
              <SlideUp delay={80}>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {schedules.map((s) => (
                    <div key={s.id} style={{
                      padding: "16px 18px",
                      background: C.surface, border: `1px solid ${C.border}`,
                      borderRadius: 12,
                    }}>
                      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <span style={{ fontSize: 17, fontWeight: 600, color: C.text }}>{s.label}</span>
                            <span style={{
                              fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase",
                              padding: "2px 8px", borderRadius: 20,
                              color: s.active ? C.green : C.muted,
                              background: s.active ? "rgba(76,175,116,.12)" : "var(--elevate-1)",
                              border: `1px solid ${s.active ? "rgba(76,175,116,.3)" : C.border}`,
                            }}>{s.active ? "Active" : "Paused"}</span>
                          </div>
                          <div style={{ fontSize: 13, color: C.muted, marginTop: 4, fontFamily: "'DM Mono', monospace" }}>
                            {s.clientName} · {s.orgs.length} org{s.orgs.length !== 1 ? "s" : ""} · Mondays at {formatIstTime(s.runHourIst, s.runMinuteIst)}
                          </div>
                          <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>
                            {s.recipientEmail ? `→ ${s.recipientEmail}` : "No recipient email set — admin copy only"}
                            {s.lastRunAt && <> · last run {new Date(s.lastRunAt).toLocaleDateString()} ({s.lastRunStatus?.startsWith("error") ? "failed" : "done"})</>}
                          </div>
                          <div style={{ fontSize: 12, color: C.muted, marginTop: 6, maxWidth: 620, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {s.orgs.join(", ")}
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                          <button onClick={() => toggleScheduleActive(s)} style={{ padding: "6px 12px", borderRadius: 7, background: "transparent", color: C.muted, border: `1px solid ${C.border}`, cursor: "pointer", fontSize: 13, fontFamily: "'Space Grotesk', sans-serif" }}>
                            {s.active ? "Pause" : "Resume"}
                          </button>
                          <button onClick={() => openEditScheduleForm(s)} style={{ padding: "6px 12px", borderRadius: 7, background: "transparent", color: C.muted, border: `1px solid ${C.border}`, cursor: "pointer", fontSize: 13, fontFamily: "'Space Grotesk', sans-serif" }}>
                            Edit
                          </button>
                          <button onClick={() => deleteSchedule(s)} style={{ padding: "6px 12px", borderRadius: 7, background: "rgba(224,92,92,.1)", color: "#e05353", border: "1px solid rgba(224,92,92,.25)", cursor: "pointer", fontSize: 13, fontFamily: "'Space Grotesk', sans-serif" }}>
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </SlideUp>
            )}
          </div>
        )}

        {/* ── Handles tab ─────────────────────────────────────────────── */}
        {activeTab === "handles" && (
          <div style={{ paddingTop: 40 }}>
            <SlideUp delay={40}>
              <div style={{ marginBottom: 28 }}>
                <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: ".2em", textTransform: "uppercase", color: C.gold, marginBottom: 10 }}>
                  Social Handles
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
                  <h2 style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 32, fontWeight: 700, letterSpacing: "-.02em", color: C.textHi, margin: 0 }}>
                    Organisation Handles
                  </h2>
                  <div style={{ display: "flex", gap: 10, flexShrink: 0 }}>
                    <button
                      onClick={() => refreshHandles()}
                      disabled={handlesSyncing}
                      style={{
                        padding: "10px 16px", borderRadius: 9,
                        background: "transparent", border: `1px solid ${C.border}`,
                        color: C.muted, fontFamily: "'Space Grotesk', sans-serif",
                        fontSize: 13, fontWeight: 600, cursor: "pointer",
                      }}
                    >
                      ↻ Refresh
                    </button>
                    <button
                      onClick={() => { void saveHandlesToServer(); }}
                      disabled={handlesSyncing}
                      style={{
                        padding: "10px 22px", borderRadius: 9,
                        background: handlesSaved ? "rgba(76,175,116,.15)" : "rgba(201,146,42,.15)",
                        border: `1px solid ${handlesSaved ? "rgba(76,175,116,.4)" : "rgba(201,146,42,.35)"}`,
                        color: handlesSaved ? C.green : C.gold,
                        fontFamily: "'Space Grotesk', sans-serif", fontSize: 13, fontWeight: 600,
                        cursor: handlesSyncing ? "wait" : "pointer", transition: "all .3s",
                      }}
                    >
                      {handlesSyncing ? "Saving…" : handlesSaved ? "✓ Saved for everyone" : "Save Handles"}
                    </button>
                  </div>
                </div>
                <p style={{ fontSize: 13, color: C.muted, marginTop: 6 }}>
                  This list is shared across all accounts. Save Handles writes your edits
                  to the shared list; Refresh pulls the latest from other accounts.
                </p>
              </div>
            </SlideUp>

            <SlideUp delay={80}>
              <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 14, overflow: "hidden" }}>
                {/* Table header */}
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)", gap: 0, borderBottom: `1px solid ${C.border}` }}>
                  {[
                    { label: "Organisation", color: C.muted },
                    { label: "LinkedIn",     color: "#0a8fd4" },
                    { label: "𝕏 Twitter",   color: "#4a9fd4" },
                    { label: "Instagram",    color: "#e05c9c" },
                    { label: "YouTube",      color: "#e53935" },
                  ].map(col => (
                    <div key={col.label} style={{
                      padding: "12px 16px",
                      fontFamily: "'DM Mono', monospace", fontSize: 9, fontWeight: 700,
                      letterSpacing: ".15em", textTransform: "uppercase", color: col.color,
                    }}>{col.label}</div>
                  ))}
                </div>

                {/* Rows — all orgs */}
                {allOrgs.map((org, i) => {
                  const ov = orgHandleOverrides[org] || { twitter: "", instagram: "", youtube: "", linkedin: "" };
                  const rowBg = i % 2 === 0 ? "transparent" : "var(--elevate-1)";
                  const cellSty: React.CSSProperties = {
                    background: "var(--elevate-1)",
                    border: `1px solid var(--border-col)`,
                    borderRadius: 6, padding: "6px 10px",
                    color: C.text,
                    fontFamily: "'DM Mono', monospace", fontSize: 12,
                    outline: "none", width: "100%", boxSizing: "border-box",
                    transition: "border-color .2s",
                  };
                  return (
                    <div key={org} style={{ display: "grid", gridTemplateColumns: "minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)", gap: 0, background: rowBg, borderBottom: `1px solid var(--border-col)` }}>
                      {/* Org name */}
                      <div style={{ padding: "10px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <span style={{ fontSize: 12, fontFamily: "'Space Grotesk', sans-serif", color: C.text }}>{org}</span>
                        <button
                          onClick={() => removeHandleOrg(org)}
                          title={`Remove ${org} from the shared list`}
                          style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 15, lineHeight: 1, padding: "0 2px", opacity: 0.5, flexShrink: 0 }}
                        >×</button>
                      </div>
                      {/* LinkedIn */}
                      <div style={{ padding: "10px 10px" }}>
                        <input
                          value={ov.linkedin}
                          onChange={e => setHandle(org, "linkedin", e.target.value)}
                          placeholder="company-slug"
                          style={{ ...cellSty, color: ov.linkedin ? "#0a8fd4" : C.muted, borderColor: ov.linkedin ? "rgba(10,143,212,.3)" : "var(--border-col)" }}
                        />
                      </div>
                      {/* Twitter */}
                      <div style={{ padding: "10px 10px" }}>
                        <input
                          value={ov.twitter}
                          onChange={e => setHandle(org, "twitter", e.target.value)}
                          placeholder="handle (no @)"
                          style={{ ...cellSty, color: ov.twitter ? "#4a9fd4" : C.muted, borderColor: ov.twitter ? "rgba(74,159,212,.3)" : "var(--border-col)" }}
                        />
                      </div>
                      {/* Instagram */}
                      <div style={{ padding: "10px 10px" }}>
                        <input
                          value={ov.instagram}
                          onChange={e => setHandle(org, "instagram", e.target.value)}
                          placeholder="handle (no @)"
                          style={{ ...cellSty, color: ov.instagram ? "#e05c9c" : C.muted, borderColor: ov.instagram ? "rgba(224,92,156,.3)" : "var(--border-col)" }}
                        />
                      </div>
                      {/* YouTube */}
                      <div style={{ padding: "10px 10px" }}>
                        <input
                          value={ov.youtube}
                          onChange={e => setHandle(org, "youtube", e.target.value)}
                          placeholder="@channel"
                          style={{ ...cellSty, color: ov.youtube ? "#e53935" : C.muted, borderColor: ov.youtube ? "rgba(229,57,53,.3)" : "var(--border-col)" }}
                        />
                      </div>
                    </div>
                  );
                })}

                {/* Add new org row */}
                <div style={{ borderTop: `1px solid ${C.border}`, background: "rgba(201,146,42,.04)" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)", gap: 0 }}>
                    <div style={{ padding: "10px 10px" }}>
                      <input
                        value={hNewOrg}
                        onChange={e => setHNewOrg(e.target.value)}
                        onKeyDown={e => { if (e.key === "Enter") addHandleOrg(); }}
                        placeholder="New organisation name…"
                        style={{
                          background: "rgba(201,146,42,.06)", border: `1px solid rgba(201,146,42,.2)`,
                          borderRadius: 6, padding: "6px 10px", color: C.goldLight,
                          fontFamily: "'Space Grotesk', sans-serif", fontSize: 12,
                          outline: "none", width: "100%", boxSizing: "border-box",
                        }}
                      />
                    </div>
                    <div style={{ padding: "10px 10px" }}>
                      <input value={hNewLi} onChange={e => setHNewLi(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addHandleOrg(); }} placeholder="company-slug" style={{ background: "rgba(10,143,212,.06)", border: "1px solid rgba(10,143,212,.2)", borderRadius: 6, padding: "6px 10px", color: "#0a8fd4", fontFamily: "'DM Mono', monospace", fontSize: 12, outline: "none", width: "100%", boxSizing: "border-box" }} />
                    </div>
                    <div style={{ padding: "10px 10px" }}>
                      <input value={hNewTw} onChange={e => setHNewTw(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addHandleOrg(); }} placeholder="twitter_handle" style={{ background: "rgba(74,159,212,.06)", border: "1px solid rgba(74,159,212,.2)", borderRadius: 6, padding: "6px 10px", color: "#4a9fd4", fontFamily: "'DM Mono', monospace", fontSize: 12, outline: "none", width: "100%", boxSizing: "border-box" }} />
                    </div>
                    <div style={{ padding: "10px 10px" }}>
                      <input value={hNewIg} onChange={e => setHNewIg(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addHandleOrg(); }} placeholder="instagram_handle" style={{ background: "rgba(224,92,156,.06)", border: "1px solid rgba(224,92,156,.2)", borderRadius: 6, padding: "6px 10px", color: "#e05c9c", fontFamily: "'DM Mono', monospace", fontSize: 12, outline: "none", width: "100%", boxSizing: "border-box" }} />
                    </div>
                    <div style={{ padding: "10px 10px", display: "flex", gap: 6 }}>
                      <input value={hNewYt} onChange={e => setHNewYt(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addHandleOrg(); }} placeholder="@youtube_channel" style={{ background: "rgba(229,57,53,.06)", border: "1px solid rgba(229,57,53,.2)", borderRadius: 6, padding: "6px 10px", color: "#e53935", fontFamily: "'DM Mono', monospace", fontSize: 12, outline: "none", flex: 1, boxSizing: "border-box" }} />
                      <button
                        onClick={addHandleOrg}
                        style={{ background: "rgba(201,146,42,.18)", border: `1px solid rgba(201,146,42,.35)`, borderRadius: 6, color: C.gold, fontSize: 16, fontWeight: 700, cursor: "pointer", padding: "0 12px", flexShrink: 0 }}
                      >+</button>
                    </div>
                  </div>
                  <div style={{ padding: "0 16px 10px", fontSize: 10, color: C.muted, fontFamily: "'DM Mono', monospace" }}>
                    Press Enter or + to add · new orgs also appear in the Dashboard org selector
                  </div>
                </div>
              </div>
            </SlideUp>
          </div>
        )}

      </div>
    </div>
  );
}
