// @ts-ignore — CommonJS Codex CLI adapter
import _codex from "./codex-cli.js";
import { readAllScopeCollection, uploadCheckpoint } from "../lib/report-storage.js";
/**
 * Pipeline loader — imports CJS pipeline modules via esbuild CJS/ESM interop.
 * These are plain CommonJS modules ported from the Vercel/Node app.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
// @ts-ignore
import _pipeline from "./pipeline.js";
// @ts-ignore
import _frameworks from "./frameworks/index.js";

export type RunCallback = (msg: string, level?: string) => void;
export interface RunConfig {
  ORGS: string[];
  DATE_FROM: string;
  DATE_TO: string;
  CLIENT_NAME: string;
  SCOPE_KEYWORDS: string[];
  AEO_QUERIES?: string[];
  SERPER_KEY: string;
  CLAUDE_KEY: string;
  OPENAI_KEY?: string;
  PERPLEXITY_KEY?: string;
  GEMINI_KEY?: string;
  YOUTUBE_KEY?: string;
  EXA_API_KEY?: string;
  APIDIRECT_KEY?: string;
  ORG_YT_HANDLES?: Record<string, string>;
  ORG_TW_HANDLES?: Record<string, string>;
  ORG_IG_HANDLES?: Record<string, string>;
  ORG_LI_HANDLES?: Record<string, string>;
  X_BEARER_TOKEN?: string;
  META_ACCESS_TOKEN?: string;
  IG_BUSINESS_ACCOUNT_ID?: string;
  /** Subject-matter framework id (air-quality, climate, sustainability). Defaults to air-quality. */
  FRAMEWORK?: string;
  /** Saved per-scope LLM measurements for an All-Scope report. */
  SCOPE_AEO?: unknown;
  /** A parsed checkpoint (see pipeline/checkpoint.js): steps 1–4b are skipped and the run resumes from it. */
  resumeCheckpoint?: unknown;
  /** Called with the gzipped checkpoint right after step 4b, so it can be stored durably. */
  onCheckpoint?: (name: string, data: Buffer) => Promise<void>;
  outDir: string;
  /** Cooperative-cancellation signal — checked between pipeline stages. */
  signal?: AbortSignal;
}
export interface ReportApiCost {
  counts: Record<string, number>;
  linesUSD: Record<string, number>;
  unitRates: Record<string, number>;
  totalUSD: number;
  totalINR: number;
  usdToInr: number;
}
export interface ReportTrendScores {
  sovScore: number;
  pressShare: number;
  llmShare: number;
  socialShare: number;
  articles: number;
  aeo: number;
  social: number;
}
export interface ReportTrendSummary {
  dateFrom: string;
  dateTo: string;
  generatedAt: string;
  orgs: string[];
  scores: Record<string, ReportTrendScores>;
  /** The stored trend-data file this came from (set by GET /trends). */
  file?: string;
  /** Subject subset of an Interactive All-Scope dataset, when present. */
  trendSubject?: string;
}
export interface RunResult {
  htmlName: string;
  pptxName: string;
  /** Real metered/estimated API cost of producing this report. */
  cost?: ReportApiCost;
  /** Per-org SoV/AEO/social scores for this report — feeds the trends dashboard. */
  trendSummary?: ReportTrendSummary;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mod = _pipeline as any;
export const run: (cfg: RunConfig, cb: RunCallback) => Promise<RunResult> =
  mod.run ?? mod.default?.run;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fwMod = _frameworks as any;
export interface FrameworkSummary {
  id: string;
  name: string;
  short: string;
  topics: { key: string; label: string }[];
  defaultScope: string[];
  aeoQuestions: string[];
}
export const listFrameworks: () => FrameworkSummary[] = fwMod.listFrameworks ?? fwMod.default?.listFrameworks;
export const frameworkIds: () => string[] = fwMod.frameworkIds ?? fwMod.default?.frameworkIds;

// The "All scopes" run: every post and article of the period, any subject, sorted into scopes and published to Interactive.
// @ts-ignore — CommonJS module, same interop as above
import _allScopes from "./all-scopes.js";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asMod = _allScopes as any;
export interface AllScopesResult {
  name: string; reportName: string; posts: number; articles: number;
  counts: Record<string, number>; articleCounts: Record<string, number>;
  costInr: number;
}
export const runAllScopes: (
  cfg: unknown,
  cb: RunCallback,
  deps: {
    publish: (name: string, body: string, entry: Record<string, unknown>) => Promise<boolean>;
    /** makes, audits and stores the long report from the saved-data form the generator resumes from; throws when it fails */
    report?: (resumeCheckpoint: unknown, scopeAeo: unknown) => Promise<{ htmlName: string }>;
  },
) => Promise<AllScopesResult> = (cfg, cb, deps) =>
  (asMod.run ?? asMod.default?.run)(cfg, cb, {
    ...deps,
    loadCollected: readAllScopeCollection,
    saveCollected: uploadCheckpoint,
    checkAuth: () => (_codex as { ensureAuth: () => Promise<boolean> }).ensureAuth(),
  });

// @ts-ignore — CommonJS module, same interop as above
import _checkpoint from "./checkpoint.js";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cpMod = _checkpoint as any;
export interface CheckpointInfo { framework: string; dateFrom: string; dateTo: string; orgCount: number; hash: string }
export const parseCheckpointName: (name: string) => CheckpointInfo | null = cpMod.parseName ?? cpMod.default?.parseName;
export const unpackCheckpoint: (buf: Buffer) => { savedAt: string; fingerprint: { orgs: string[] } } = cpMod.unpack ?? cpMod.default?.unpack;
export const checkpointRecountable: (chk: unknown) => boolean = cpMod.recountable ?? cpMod.default?.recountable;
export const checkpointMismatch: (chk: unknown, fp: unknown) => string[] = cpMod.mismatch ?? cpMod.default?.mismatch;
export const checkpointFingerprint: (cfg: unknown, frameworkId: string) => unknown = cpMod.fingerprint ?? cpMod.default?.fingerprint;
