import { isOperationalSource } from "./usage";

export interface FeedbackEnv {
  FEEDBACK_RATE_KEY?: string;
  FEEDBACK_READ_KEY?: string;
  HEALTH_READ_KEY?: string;
  FEEDBACK?: KVNamespace;
  FEEDBACK_RATE?: KVNamespace;
}

interface FeedbackPayload {
  schema_version: 1;
  submission_id: string;
  reason: FeedbackReason;
  stage: FeedbackStage;
  surface: FeedbackSurface;
  locale: FeedbackLocale;
  version: string;
}

interface StoredFeedbackRecord {
  schema_version: 1;
  feedback_id: string;
  received_at: string;
  updated_at: string;
  scope: "natural";
  category: FeedbackCategory;
  reason: FeedbackReason;
  stage: FeedbackStage;
  surface: FeedbackSurface;
  locale: FeedbackLocale;
  version: string;
  summary: string;
  payload_sha256: string;
  status: "triage";
  evidence_ref: string;
  linked_backlog_id: null;
  resolution_ref: null;
}

interface FeedbackIndexRecord {
  category: FeedbackCategory;
  reason: FeedbackReason;
  stage: FeedbackStage;
  surface: FeedbackSurface;
  locale: FeedbackLocale;
  version: string;
}

type FeedbackCategory = "helpful" | "answer_quality" | "flow" | "translation_or_source" | "speed" | "ai_tone" | "bug";
type FeedbackReason =
  | "answer_helpful"
  | "answer_not_relevant"
  | "question_not_ready"
  | "next_step_unclear"
  | "privacy_concern"
  | "source_clarity"
  | "expected_effort"
  | "ai_tone_unhelpful"
  | "technical_failure";
type FeedbackStage = "before_cast" | "after_source" | "after_reading" | "general";
type FeedbackSurface =
  | "web_r"
  | "web_try"
  | "web_home"
  | "web_tarot"
  | "web_two_lenses"
  | "web_support"
  | "android_app_iching"
  | "ios_app_iching"
  | "ios_app_tarot";
type FeedbackLocale =
  | "en"
  | "zh"
  | "zh-Hant"
  | "ja"
  | "es"
  | "fr"
  | "de"
  | "pt"
  | "ko"
  | "it"
  | "ru"
  | "ar"
  | "hi"
  | "id"
  | "bilingual";

const MAX_BODY_BYTES = 4096;
const NATURAL_RECORD_TTL_SECONDS = 60 * 60 * 24 * 180;
const NATURAL_INDEX_TTL_SECONDS = 60 * 60 * 24 * 35;
const RATE_LIMIT_TTL_SECONDS = 60 * 60 * 36;
const NATURAL_DAILY_RATE_LIMIT = 5;
const FEEDBACK_PREFIX = "feedback:v1";
const ALLOWED_FIELDS = new Set([
  "schema_version",
  "submission_id",
  "reason",
  "stage",
  "surface",
  "locale",
  "version",
]);
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const REASONS = new Set<FeedbackReason>([
  "answer_helpful",
  "answer_not_relevant",
  "question_not_ready",
  "next_step_unclear",
  "privacy_concern",
  "source_clarity",
  "expected_effort",
  "ai_tone_unhelpful",
  "technical_failure",
]);
const STAGES = new Set<FeedbackStage>(["before_cast", "after_source", "after_reading", "general"]);
const SURFACES = new Set<FeedbackSurface>([
  "web_r",
  "web_try",
  "web_home",
  "web_tarot",
  "web_two_lenses",
  "web_support",
  "android_app_iching",
  "ios_app_iching",
  "ios_app_tarot",
]);
const LOCALES = new Set<FeedbackLocale>([
  "en",
  "zh",
  "zh-Hant",
  "ja",
  "es",
  "fr",
  "de",
  "pt",
  "ko",
  "it",
  "ru",
  "ar",
  "hi",
  "id",
  "bilingual",
]);

const CATEGORY_BY_REASON: Record<FeedbackReason, FeedbackCategory> = {
  answer_helpful: "helpful",
  answer_not_relevant: "answer_quality",
  question_not_ready: "flow",
  next_step_unclear: "flow",
  privacy_concern: "flow",
  source_clarity: "translation_or_source",
  expected_effort: "speed",
  ai_tone_unhelpful: "ai_tone",
  technical_failure: "bug",
};

const SUMMARY_BY_REASON: Record<FeedbackReason, string> = {
  answer_helpful: "The answer gave the user a useful next step.",
  answer_not_relevant: "The answer did not address the user's question.",
  question_not_ready: "The user was not ready with a question.",
  next_step_unclear: "The user was unsure what would happen next.",
  privacy_concern: "The user had a privacy concern before continuing.",
  source_clarity: "The sources or wording were hard to understand.",
  expected_effort: "The flow appeared to require too much time or effort.",
  ai_tone_unhelpful: "The AI reflection tone did not feel helpful.",
  technical_failure: "The user encountered something that did not work.",
};

class FeedbackRequestError extends Error {
  constructor(
    readonly code: string,
    readonly httpStatus: number,
    readonly retryable = false,
  ) {
    super(code);
  }
}

function feedbackHeaders(req: Request, extra: Record<string, string> = {}): Record<string, string> {
  const origin = req.headers.get("Origin");
  return {
    "Cache-Control": "no-store",
    "Vary": "Origin",
    ...(origin && isAllowedOrigin(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
    ...extra,
  };
}

function isAllowedOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.protocol === "https:" && (url.hostname === "yarrow.pages.dev" || url.hostname.endsWith(".yarrow.pages.dev"))) {
      return true;
    }
    return (url.protocol === "http:" || url.protocol === "https:")
      && (url.hostname === "127.0.0.1" || url.hostname === "localhost");
  } catch {
    return false;
  }
}

function rejectForeignBrowserOrigin(req: Request): Response | null {
  const origin = req.headers.get("Origin");
  if (!origin || isAllowedOrigin(origin)) return null;
  return errorResponse(req, new FeedbackRequestError("origin_not_allowed", 403));
}

type NativeFeedbackIdentity = {
  releaseClient: "android_app" | "ios_app" | "ios_app_tarot";
  qaClients: readonly string[];
};

const NATIVE_FEEDBACK_IDENTITIES: Partial<Record<FeedbackSurface, NativeFeedbackIdentity>> = {
  android_app_iching: {
    releaseClient: "android_app",
    qaClients: ["product_qa_android_debug", "product_qa_android_sideload"],
  },
  ios_app_iching: {
    releaseClient: "ios_app",
    qaClients: ["product_qa_ios_debug"],
  },
  ios_app_tarot: {
    releaseClient: "ios_app_tarot",
    qaClients: ["product_qa_ios_tarot_debug"],
  },
};

function nativeFeedbackIdentity(surface: FeedbackSurface): NativeFeedbackIdentity | null {
  return NATIVE_FEEDBACK_IDENTITIES[surface] ?? null;
}

function validateNativeFeedbackClient(
  req: Request,
  payload: FeedbackPayload,
): { qaExcluded: boolean } | FeedbackRequestError {
  const identity = nativeFeedbackIdentity(payload.surface);
  if (!identity) return { qaExcluded: false };
  if (req.headers.get("Origin")) {
    return new FeedbackRequestError("native_origin_not_allowed", 403);
  }
  const client = req.headers.get("X-Yarrow-Client")?.trim() ?? "";
  if (!client) return new FeedbackRequestError("native_client_required", 403);
  if (client === identity.releaseClient) return { qaExcluded: false };
  if (identity.qaClients.includes(client)) return { qaExcluded: true };
  return new FeedbackRequestError("native_client_surface_mismatch", 403);
}

function errorResponse(req: Request, error: FeedbackRequestError): Response {
  return Response.json({
    ok: false,
    error: {
      code: error.code,
      retryable: error.retryable,
    },
  }, {
    status: error.httpStatus,
    headers: feedbackHeaders(req),
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function parsePayload(req: Request): Promise<FeedbackPayload> {
  const contentType = req.headers.get("Content-Type") ?? "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw new FeedbackRequestError("invalid_content_type", 415);
  }

  const declaredLength = Number(req.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    throw new FeedbackRequestError("payload_too_large", 413);
  }

  const text = await readCappedBody(req, MAX_BODY_BYTES);

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new FeedbackRequestError("invalid_json", 400);
  }
  if (!isRecord(raw)) throw new FeedbackRequestError("invalid_payload", 400);
  if (Object.keys(raw).some((key) => !ALLOWED_FIELDS.has(key))) {
    throw new FeedbackRequestError("unknown_field", 400);
  }
  if (raw.schema_version !== 1) throw new FeedbackRequestError("invalid_schema_version", 400);
  if (typeof raw.submission_id !== "string" || !UUID_V4_RE.test(raw.submission_id)) {
    throw new FeedbackRequestError("invalid_submission_id", 400);
  }
  if (typeof raw.reason !== "string" || !REASONS.has(raw.reason as FeedbackReason)) {
    throw new FeedbackRequestError("invalid_reason", 400);
  }
  if (typeof raw.stage !== "string" || !STAGES.has(raw.stage as FeedbackStage)) {
    throw new FeedbackRequestError("invalid_stage", 400);
  }
  if (typeof raw.surface !== "string" || !SURFACES.has(raw.surface as FeedbackSurface)) {
    throw new FeedbackRequestError("invalid_surface", 400);
  }
  if (typeof raw.locale !== "string" || !LOCALES.has(raw.locale as FeedbackLocale)) {
    throw new FeedbackRequestError("invalid_locale", 400);
  }
  if (typeof raw.version !== "string" || !VERSION_RE.test(raw.version)) {
    throw new FeedbackRequestError("invalid_version", 400);
  }

  return {
    schema_version: 1,
    submission_id: raw.submission_id.toLowerCase(),
    reason: raw.reason as FeedbackReason,
    stage: raw.stage as FeedbackStage,
    surface: raw.surface as FeedbackSurface,
    locale: raw.locale as FeedbackLocale,
    version: raw.version,
  };
}

async function readCappedBody(req: Request, maxBytes: number): Promise<string> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new FeedbackRequestError("payload_too_large", 413);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  chunks.forEach((chunk) => {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  });
  return new TextDecoder().decode(body);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function canonicalPayload(payload: FeedbackPayload): string {
  return JSON.stringify({
    schema_version: payload.schema_version,
    submission_id: payload.submission_id,
    reason: payload.reason,
    stage: payload.stage,
    surface: payload.surface,
    locale: payload.locale,
    version: payload.version,
  });
}

function recordKey(submissionId: string): string {
  return `${FEEDBACK_PREFIX}:record:natural:${submissionId}`;
}

function naturalIndexKey(record: StoredFeedbackRecord): string {
  const day = record.received_at.slice(0, 10);
  return `${FEEDBACK_PREFIX}:index:natural:${day}:${record.feedback_id.slice(4)}`;
}

function indexKey(record: StoredFeedbackRecord): string {
  return naturalIndexKey(record);
}

function indexValue(record: StoredFeedbackRecord): string {
  const value: FeedbackIndexRecord = {
    category: record.category,
    reason: record.reason,
    stage: record.stage,
    surface: record.surface,
    locale: record.locale,
    version: record.version,
  };
  return JSON.stringify(value);
}

function expirationFrom(receivedAt: string, ttlSeconds: number): number {
  return Math.floor(new Date(receivedAt).getTime() / 1000) + ttlSeconds;
}

function receiptPath(feedbackId: string): string {
  return `/api/feedback/receipt/${feedbackId}`;
}

function receiptResponse(req: Request, record: StoredFeedbackRecord, status: number, deduplicated: boolean): Response {
  const statusUrl = receiptPath(record.feedback_id);
  return Response.json({
    ok: true,
    receipt: {
      feedback_id: record.feedback_id,
      received_at: record.received_at,
      state: "received",
      status_url: statusUrl,
      deduplicated,
    },
  }, {
    status,
    headers: feedbackHeaders(req, { "Location": statusUrl }),
  });
}

function qaExcludedResponse(req: Request, payload: FeedbackPayload): Response {
  const receivedAt = new Date().toISOString();
  return Response.json({
    ok: true,
    receipt: {
      feedback_id: `fbq_${payload.submission_id}`,
      received_at: receivedAt,
      state: "excluded_qa",
      status_url: null,
      deduplicated: false,
    },
  }, {
    status: 200,
    headers: feedbackHeaders(req),
  });
}

async function rateSubjectHash(env: FeedbackEnv, day: string, ip: string): Promise<string> {
  const secret = env.FEEDBACK_RATE_KEY?.trim();
  if (!secret) throw new FeedbackRequestError("feedback_rate_unavailable", 503, true);
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`feedback:${day}:${ip.toLowerCase()}`));
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

async function enforceNaturalRateLimit(req: Request, env: FeedbackEnv): Promise<void> {
  if (!env.FEEDBACK_RATE) throw new FeedbackRequestError("feedback_rate_unavailable", 503, true);
  const ip = req.headers.get("CF-Connecting-IP")?.trim();
  if (!ip) throw new FeedbackRequestError("feedback_rate_subject_unavailable", 503, true);
  const day = new Date().toISOString().slice(0, 10);
  const subjectHash = await rateSubjectHash(env, day, ip);
  const prefix = `${FEEDBACK_PREFIX}:rate:${day}:${subjectHash}:slot:`;
  for (let slot = 1; slot <= NATURAL_DAILY_RATE_LIMIT; slot += 1) {
    const key = `${prefix}${slot}`;
    if (await env.FEEDBACK_RATE.get(key)) continue;
    await env.FEEDBACK_RATE.put(key, "1", { expirationTtl: RATE_LIMIT_TTL_SECONDS });
    return;
  }
  throw new FeedbackRequestError("feedback_rate_limited", 429, true);
}

async function readStoredRecord(namespace: KVNamespace, key: string): Promise<StoredFeedbackRecord | null> {
  const value = await namespace.get(key);
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (!isRecord(parsed) || typeof parsed.feedback_id !== "string" || typeof parsed.payload_sha256 !== "string") {
      throw new Error("invalid feedback record");
    }
    return parsed as unknown as StoredFeedbackRecord;
  } catch {
    throw new FeedbackRequestError("feedback_store_corrupt", 503, true);
  }
}

async function handleSubmit(req: Request, env: FeedbackEnv): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: feedbackHeaders(req, {
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Yarrow-QA-Source, X-Yarrow-Client",
      }),
    });
  }
  if (req.method !== "POST") return new Response("method not allowed", { status: 405, headers: feedbackHeaders(req) });

  let payload: FeedbackPayload;
  try {
    payload = await parsePayload(req);
  } catch (error) {
    return errorResponse(
      req,
      error instanceof FeedbackRequestError ? error : new FeedbackRequestError("invalid_payload", 400),
    );
  }

  const rawQaSource = req.headers.get("X-Yarrow-QA-Source")?.trim() ?? "";
  if (rawQaSource && !isOperationalSource(rawQaSource)) {
    return errorResponse(req, new FeedbackRequestError("invalid_qa_source", 400));
  }
  if (rawQaSource) return qaExcludedResponse(req, payload);

  const nativeValidation = validateNativeFeedbackClient(req, payload);
  if (nativeValidation instanceof FeedbackRequestError) {
    return errorResponse(req, nativeValidation);
  }
  if (nativeValidation.qaExcluded) return qaExcludedResponse(req, payload);
  if (!nativeFeedbackIdentity(payload.surface) && !req.headers.get("Origin")) {
    return errorResponse(req, new FeedbackRequestError("origin_required", 403));
  }
  if (!env.FEEDBACK) return errorResponse(req, new FeedbackRequestError("feedback_store_unavailable", 503, true));

  const payloadHash = await sha256Hex(canonicalPayload(payload));
  const key = recordKey(payload.submission_id);

  try {
    const existing = await readStoredRecord(env.FEEDBACK, key);
    if (existing) {
      if (existing.payload_sha256 !== payloadHash) {
        return errorResponse(req, new FeedbackRequestError("submission_id_conflict", 409));
      }
      const existingIndexKey = indexKey(existing);
      if (!(await env.FEEDBACK.get(existingIndexKey))) {
        await env.FEEDBACK.put(existingIndexKey, indexValue(existing), {
          expiration: expirationFrom(existing.received_at, NATURAL_INDEX_TTL_SECONDS),
        });
      }
      return receiptResponse(req, existing, 200, true);
    }

    await enforceNaturalRateLimit(req, env);

    const receivedAt = new Date().toISOString();
    const feedbackId = `fbn_${payload.submission_id}`;
    const record: StoredFeedbackRecord = {
      schema_version: 1,
      feedback_id: feedbackId,
      received_at: receivedAt,
      updated_at: receivedAt,
      scope: "natural",
      category: CATEGORY_BY_REASON[payload.reason],
      reason: payload.reason,
      stage: payload.stage,
      surface: payload.surface,
      locale: payload.locale,
      version: payload.version,
      summary: SUMMARY_BY_REASON[payload.reason],
      payload_sha256: payloadHash,
      status: "triage",
      evidence_ref: `feedback:${feedbackId}`,
      linked_backlog_id: null,
      resolution_ref: null,
    };

    await env.FEEDBACK.put(key, JSON.stringify(record), {
      expiration: expirationFrom(receivedAt, NATURAL_RECORD_TTL_SECONDS),
    });
    await env.FEEDBACK.put(indexKey(record), indexValue(record), {
      expiration: expirationFrom(receivedAt, NATURAL_INDEX_TTL_SECONDS),
    });
    return receiptResponse(req, record, 201, false);
  } catch (error) {
    if (error instanceof FeedbackRequestError) return errorResponse(req, error);
    return errorResponse(req, new FeedbackRequestError("feedback_store_unconfirmed", 503, true));
  }
}

async function handleReceipt(req: Request, env: FeedbackEnv, feedbackId: string): Promise<Response> {
  if (req.method !== "GET") return new Response("method not allowed", { status: 405, headers: feedbackHeaders(req) });
  if (!env.FEEDBACK) return errorResponse(req, new FeedbackRequestError("feedback_store_unavailable", 503, true));

  const match = /^fbn_([0-9a-f-]+)$/i.exec(feedbackId);
  if (!match || !UUID_V4_RE.test(match[1])) {
    return errorResponse(req, new FeedbackRequestError("feedback_not_found", 404));
  }
  try {
    const record = await readStoredRecord(env.FEEDBACK, recordKey(match[1].toLowerCase()));
    if (!record) return errorResponse(req, new FeedbackRequestError("feedback_not_found", 404));
    return Response.json({
      feedback_id: record.feedback_id,
      received_at: record.received_at,
      updated_at: record.updated_at,
      state: "received",
    }, { headers: feedbackHeaders(req) });
  } catch (error) {
    return errorResponse(
      req,
      error instanceof FeedbackRequestError
        ? error
        : new FeedbackRequestError("feedback_read_failed", 503, true),
    );
  }
}

function utcDate(offsetDays = 0): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function addCount(target: Record<string, number>, key: string): void {
  target[key] = (target[key] ?? 0) + 1;
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let diff = left.length ^ right.length;
  const max = Math.max(left.length, right.length);
  for (let index = 0; index < max; index += 1) {
    diff |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return diff === 0;
}

async function authorizedSummary(req: Request, env: FeedbackEnv): Promise<boolean> {
  const readKey = (env.FEEDBACK_READ_KEY ?? env.HEALTH_READ_KEY)?.trim();
  if (!readKey) throw new FeedbackRequestError("feedback_summary_unavailable", 503, true);
  const url = new URL(req.url);
  const auth = req.headers.get("Authorization") ?? "";
  const bearer = auth.match(/^Bearer\s+(.+)$/i)?.[1];
  const supplied = bearer ?? url.searchParams.get("key") ?? "";
  if (!supplied) return false;
  return constantTimeEqual(supplied, readKey);
}

function parseIndexRecord(value: string | null): FeedbackIndexRecord {
  if (!value) throw new FeedbackRequestError("feedback_summary_incomplete", 503, true);
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new FeedbackRequestError("feedback_summary_corrupt", 503, true);
  }
  if (!isRecord(parsed)
    || typeof parsed.category !== "string"
    || !Object.values(CATEGORY_BY_REASON).includes(parsed.category as FeedbackCategory)
    || typeof parsed.reason !== "string"
    || !REASONS.has(parsed.reason as FeedbackReason)
    || CATEGORY_BY_REASON[parsed.reason as FeedbackReason] !== parsed.category
    || typeof parsed.stage !== "string"
    || !STAGES.has(parsed.stage as FeedbackStage)
    || typeof parsed.surface !== "string"
    || !SURFACES.has(parsed.surface as FeedbackSurface)
    || typeof parsed.locale !== "string"
    || !LOCALES.has(parsed.locale as FeedbackLocale)
    || typeof parsed.version !== "string"
    || !VERSION_RE.test(parsed.version)) {
    throw new FeedbackRequestError("feedback_summary_corrupt", 503, true);
  }
  return parsed as unknown as FeedbackIndexRecord;
}

async function listIndexKeys(namespace: KVNamespace, prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await namespace.list({ prefix, cursor });
    page.keys.forEach((key) => keys.push(key.name));
    if (page.list_complete) break;
    cursor = "cursor" in page ? page.cursor : undefined;
  } while (cursor);
  return keys;
}

async function handleSummary(req: Request, env: FeedbackEnv): Promise<Response> {
  if (req.method !== "GET") return new Response("method not allowed", { status: 405, headers: feedbackHeaders(req) });
  if (!env.FEEDBACK) return errorResponse(req, new FeedbackRequestError("feedback_store_unavailable", 503, true));

  try {
    if (!(await authorizedSummary(req, env))) {
      return errorResponse(req, new FeedbackRequestError("feedback_summary_unauthorized", 401));
    }
  } catch (error) {
    return errorResponse(
      req,
      error instanceof FeedbackRequestError
        ? error
        : new FeedbackRequestError("feedback_summary_unavailable", 503, true),
    );
  }

  const url = new URL(req.url);
  const days = Math.min(Math.max(parseInt(url.searchParams.get("days") ?? "7", 10) || 7, 1), 30);
  const summary = {
    generated_at: new Date().toISOString(),
    window_days: days,
    scope: "natural_only",
    total_received: 0,
    by_category: Object.create(null) as Record<string, number>,
    by_reason: Object.create(null) as Record<string, number>,
    by_stage: Object.create(null) as Record<string, number>,
    by_surface: Object.create(null) as Record<string, number>,
    by_locale: Object.create(null) as Record<string, number>,
    by_version: Object.create(null) as Record<string, number>,
    qa_excluded: true,
    privacy: "Aggregate enumerated counts only; no question text, reading text, free text, device identifiers, or raw IP addresses.",
  };

  try {
    for (let offset = 0; offset < days; offset += 1) {
      const day = utcDate(-offset);
      const keys = await listIndexKeys(env.FEEDBACK, `${FEEDBACK_PREFIX}:index:natural:${day}:`);
      for (const key of keys) {
        const item = parseIndexRecord(await env.FEEDBACK.get(key));
        summary.total_received += 1;
        addCount(summary.by_category, item.category);
        addCount(summary.by_reason, item.reason);
        addCount(summary.by_stage, item.stage);
        addCount(summary.by_surface, item.surface);
        addCount(summary.by_locale, item.locale);
        addCount(summary.by_version, item.version);
      }
    }
    return Response.json(summary, { headers: feedbackHeaders(req) });
  } catch {
    return errorResponse(req, new FeedbackRequestError("feedback_summary_failed", 503, true));
  }
}

export async function handleFeedbackRequest(req: Request, env: FeedbackEnv): Promise<Response> {
  const originError = rejectForeignBrowserOrigin(req);
  if (originError) return originError;

  const url = new URL(req.url);
  if (url.pathname === "/api/feedback") return handleSubmit(req, env);
  if (url.pathname === "/api/feedback/summary") return handleSummary(req, env);
  const receiptPrefix = "/api/feedback/receipt/";
  if (url.pathname.startsWith(receiptPrefix)) {
    try {
      return handleReceipt(req, env, decodeURIComponent(url.pathname.slice(receiptPrefix.length)));
    } catch {
      return errorResponse(req, new FeedbackRequestError("feedback_not_found", 404));
    }
  }
  return new Response("not found", { status: 404, headers: feedbackHeaders(req) });
}
