export interface UsageEnv {
  PROXY_KEY?: string;
  USAGE_READ_KEY?: string;
  QUOTA: KVNamespace;
}

export interface UsageEvent {
  source: string;
  action: string;
  status?: string;
  latencyMs?: number;
  subject?: {
    scope: string;
    id?: string | null;
  };
}

interface UsageDaySummary {
  date: string;
  total_events: number;
  entry_events: number;
  unique_entries: number;
  real_readings: number;
  unique_readers: number;
  mcp_readings: number;
  unique_mcp_readers: number;
  by_source: Record<string, number>;
  by_action: Record<string, number>;
  by_status: Record<string, number>;
  details: Record<string, number>;
}

export type ReflectionLatencyBucket =
  | "under_8s"
  | "8_to_15s"
  | "15_to_25s"
  | "25_to_40s"
  | "40_to_55s"
  | "55s_plus";

interface UsageDayResult {
  summary: UsageDaySummary;
  reflectionLatencyBuckets: Record<ReflectionLatencyBucket, number>;
  reflectionAttemptsByStatus: Record<string, number>;
  mcpReflectionLatencyBuckets: Record<ReflectionLatencyBucket, number>;
  mcpReflectionAttemptsByStatus: Record<string, number>;
}

const LEGACY_PREFIX = "usage:v1";
const PREFIX = "usage:v2";
const COUNTER_TTL_SECONDS = 60 * 60 * 24 * 35;
const API_READING_ACTIONS = new Set(["api_divine", "api_divine_stream"]);
const MCP_TOOL_READING_ACTIONS = new Set([
  "mcp_tool_divine",
  "mcp_tool_tarot_reading",
  "mcp_tool_two_lenses",
]);
const READING_ACTIONS = new Set([
  ...API_READING_ACTIONS,
  ...MCP_TOOL_READING_ACTIONS,
]);
// Only fixed, low-cardinality product clients may turn an MCP tool call into
// a natural product reading. Unknown, user-supplied, or integration client
// labels fail closed into the separate MCP totals.
const PRODUCT_MCP_CLIENT_SOURCES = new Set([
  "homepage_web",
  "ready_web",
  "try_web",
  "daily_guide_web",
  "tarot_web",
  "two_lenses_web",
  "android_app_tarot",
  "android_app_two_lenses",
  "ios_app_tarot",
  "ios_app_two_lenses",
]);
const ENTRY_ACTIONS = new Set([
  "landing_view",
  "guide_view",
  "reference_view",
  "ready_question_landing",
  "ready_question_view",
  "try_focus_click",
  "question_edit_focus",
  "question_edit_click",
  "question_change",
  "scenario_click",
  "own_question_click",
  "try_click",
  "source_preview_success",
  "continue_reflection_click",
  "reading_success",
  "reading_failed",
  "two_lenses_start",
  "two_lenses_preview_success",
  "two_lenses_compare_success",
  "two_lenses_failed",
  "share_click",
  "telegram_click",
  "app_store_click",
  "play_store_click",
  "support_click",
  "feedback_click",
]);
const RETENTION_ACTIONS = new Set([
  "journal_save_success",
  "saved_reading_opened",
]);
const OPERATIONAL_ACTIONS = new Set(["health_divine", "server_card"]);
const OPERATIONAL_SOURCE_PREFIXES = [
  "codex_",
  "codex-",
  "health_",
  "health-",
  "product_live_",
  "product-live-",
  "product_qa_",
  "product-qa-",
  "qa_",
  "qa-",
  "smoke_",
  "smoke-",
];
const OPERATIONAL_SOURCES = new Set([
  "worker_cron",
  // YAR-062 used this exact non-prefixed ref for a mocked browser header
  // interception. Its content-free entry events remain TTL-bound but must
  // never be reported as natural traffic.
  "facebook_yar062_header_contract",
]);
// These low-cardinality refs are reserved for native feature builds, but they
// are not natural-user evidence until the matching store version is publicly
// visible. Set a source to the first full UTC day after verified propagation;
// keeping it null fails closed without deleting the raw TTL-bound event.
const NATIVE_FEATURE_SOURCE_REPORTING_START_UTC: Record<string, string | null> = {
  // Android 0.1.25 (27), the first public build carrying these sources, was
  // verified in US/CN/JP at 2026-08-07 03:30 UTC. Begin only on the next full
  // UTC day so every retained 2026-08-07 pre-propagation QA key stays excluded.
  android_app_tarot: "2026-08-08",
  android_app_two_lenses: "2026-08-08",
  ios_app_tarot: null,
  ios_app_two_lenses: null,
};
const PERSISTED_ACTIONS = new Set([
  ...READING_ACTIONS,
  ...ENTRY_ACTIONS,
  ...RETENTION_ACTIONS,
]);
const PERSISTED_STATUSES = new Set(["success", "daily_limit", "upstream_error", "error"]);
const REFLECTION_LATENCY_MIN_SAMPLE = 20;
const REFLECTION_LATENCY_BUCKETS: Array<{
  key: ReflectionLatencyBucket;
  upperBoundMs: number | null;
}> = [
  { key: "under_8s", upperBoundMs: 8_000 },
  { key: "8_to_15s", upperBoundMs: 15_000 },
  { key: "15_to_25s", upperBoundMs: 25_000 },
  { key: "25_to_40s", upperBoundMs: 40_000 },
  { key: "40_to_55s", upperBoundMs: 55_000 },
  { key: "55s_plus", upperBoundMs: null },
];

function emptyLatencyBuckets(): Record<ReflectionLatencyBucket, number> {
  return Object.fromEntries(
    REFLECTION_LATENCY_BUCKETS.map(({ key }) => [key, 0]),
  ) as Record<ReflectionLatencyBucket, number>;
}

export function reflectionLatencyBucket(latencyMs: number | undefined): ReflectionLatencyBucket | undefined {
  if (!Number.isFinite(latencyMs) || (latencyMs ?? -1) < 0) return undefined;
  if ((latencyMs as number) < 8_000) return "under_8s";
  if ((latencyMs as number) < 15_000) return "8_to_15s";
  if ((latencyMs as number) < 25_000) return "15_to_25s";
  if ((latencyMs as number) < 40_000) return "25_to_40s";
  if ((latencyMs as number) < 55_000) return "40_to_55s";
  return "55s_plus";
}

function latencyPercentileBucket(
  buckets: Record<ReflectionLatencyBucket, number>,
  sampleCount: number,
  percentile: number,
): { bucket: ReflectionLatencyBucket; upperBoundMs: number | null } | undefined {
  if (sampleCount <= 0) return undefined;
  const target = Math.max(1, Math.ceil(sampleCount * percentile));
  let cumulative = 0;
  for (const definition of REFLECTION_LATENCY_BUCKETS) {
    cumulative += buckets[definition.key] ?? 0;
    if (cumulative >= target) {
      return { bucket: definition.key, upperBoundMs: definition.upperBoundMs };
    }
  }
  return undefined;
}

type ReflectionPerformanceInput = Pick<
  UsageDayResult,
  "reflectionLatencyBuckets" | "reflectionAttemptsByStatus"
>;

export function buildReflectionPerformanceSummary(
  results: ReflectionPerformanceInput[],
  scope = "successful natural product reflections in the requested window",
) {
  const buckets = emptyLatencyBuckets();
  const attemptsByStatus: Record<string, number> = Object.create(null);

  for (const result of results) {
    for (const { key } of REFLECTION_LATENCY_BUCKETS) {
      buckets[key] += result.reflectionLatencyBuckets[key] ?? 0;
    }
    for (const [status, count] of Object.entries(result.reflectionAttemptsByStatus)) {
      attemptsByStatus[status] = (attemptsByStatus[status] ?? 0) + count;
    }
  }

  const sampleCount = Object.values(buckets).reduce((sum, count) => sum + count, 0);
  const attemptCount = Object.values(attemptsByStatus).reduce((sum, count) => sum + count, 0);
  const publishable = sampleCount >= REFLECTION_LATENCY_MIN_SAMPLE;
  const p50 = publishable ? latencyPercentileBucket(buckets, sampleCount, 0.5) : undefined;
  const p95 = publishable ? latencyPercentileBucket(buckets, sampleCount, 0.95) : undefined;
  const upstreamErrors = attemptsByStatus.upstream_error ?? 0;
  const otherErrors = attemptsByStatus.error ?? 0;

  return {
    schema: "coarse_latency_bucket_v1",
    scope,
    exact_elapsed_persisted: false,
    minimum_publishable_sample: REFLECTION_LATENCY_MIN_SAMPLE,
    sample_count: sampleCount,
    attempt_count: attemptCount,
    publishable,
    buckets: publishable ? buckets : null,
    p50_bucket: p50?.bucket ?? null,
    p50_upper_bound_ms: p50?.upperBoundMs ?? null,
    p95_bucket: p95?.bucket ?? null,
    p95_upper_bound_ms: p95?.upperBoundMs ?? null,
    completion_rate: publishable
      ? (attemptsByStatus.success ?? 0) / attemptCount
      : null,
    upstream_error_rate: publishable
      ? upstreamErrors / attemptCount
      : null,
    other_error_rate: publishable
      ? otherErrors / attemptCount
      : null,
  };
}

function utcDate(offsetDays = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function normalizeSegment(value: string | undefined): string {
  const normalized = (value ?? "unknown")
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return normalized || "unknown";
}

export function isOperationalSource(value: string | undefined): boolean {
  const source = normalizeSegment(value);
  return OPERATIONAL_SOURCE_PREFIXES.some((prefix) => source.startsWith(prefix))
    || OPERATIONAL_SOURCES.has(source);
}

export function isSourceEligibleForNaturalReport(
  value: string | undefined,
  day: string,
): boolean {
  const source = normalizeSegment(value);
  if (!(source in NATIVE_FEATURE_SOURCE_REPORTING_START_UTC)) return true;
  const reportingStart = NATIVE_FEATURE_SOURCE_REPORTING_START_UTC[source];
  return reportingStart !== null && day >= reportingStart;
}

function readingClass(source: string, action: string): "natural" | "mcp" | undefined {
  if (API_READING_ACTIONS.has(action)) return "natural";
  if (!MCP_TOOL_READING_ACTIONS.has(action)) return undefined;
  return PRODUCT_MCP_CLIENT_SOURCES.has(source) ? "natural" : "mcp";
}

export function entrySubjectScope(action: string): string {
  const normalized = normalizeSegment(action);
  if (normalized === "journal_save_success") return "journal_save";
  if (normalized === "saved_reading_opened") return "journal_return";
  return "entry";
}

async function hashSubject(env: UsageEnv, day: string, scope: string, id: string): Promise<string> {
  const encoder = new TextEncoder();
  const secret = env.PROXY_KEY || "yarrow-usage-local-dev";
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`${day}:${scope}:${id}`));
  return [...new Uint8Array(signature)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let diff = left.length ^ right.length;
  const max = Math.max(left.length, right.length);
  for (let i = 0; i < max; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

async function recordUsage(env: UsageEnv, event: UsageEvent): Promise<void> {
  const day = utcDate();
  const source = normalizeSegment(event.source);
  const action = normalizeSegment(event.action);
  const status = normalizeSegment(event.status ?? "success");
  const subjectId = event.subject?.id?.trim();
  const scope = subjectId ? normalizeSegment(event.subject?.scope) : "none";
  const subjectHash = subjectId ? await hashSubject(env, day, scope, subjectId) : "none";
  const latencyBucket = status === "success" && READING_ACTIONS.has(action)
    ? reflectionLatencyBucket(event.latencyMs)
    : undefined;
  const latencySegment = latencyBucket ? `:latency_${latencyBucket}` : "";
  const eventId = crypto.randomUUID();
  await env.QUOTA.put(`${PREFIX}:${day}:event:${source}:${action}:${status}:${scope}:${subjectHash}${latencySegment}:${eventId}`, "1", {
    expirationTtl: COUNTER_TTL_SECONDS,
  });
}

// Pure policy export: production uses this before any KV write, and the
// regression suite imports the exact same function so reporting tests cannot
// mask a persistence-boundary regression.
export function shouldPersistUsage(event: UsageEvent): boolean {
  const source = normalizeSegment(event.source);
  const action = normalizeSegment(event.action);
  const status = normalizeSegment(event.status ?? "success");
  if (isOperationalSource(source)) return false;
  if (OPERATIONAL_ACTIONS.has(action)) return false;
  return PERSISTED_ACTIONS.has(action) && PERSISTED_STATUSES.has(status);
}

export function trackUsage(
  env: UsageEnv,
  ctx: ExecutionContext | undefined,
  event: UsageEvent,
): void {
  if (!shouldPersistUsage(event)) return;

  const task = recordUsage(env, event).catch((error) => {
    console.log(JSON.stringify({ level: "warn", event: "usage_record_failed", message: String(error) }));
  });
  if (ctx) {
    ctx.waitUntil(task);
    return;
  }
  void task;
}

export function detectClientKind(req: Request, fallback: string): string {
  const ua = req.headers.get("User-Agent")?.toLowerCase() ?? "";
  const explicit = req.headers.get("X-Yarrow-Client")?.toLowerCase();
  if (explicit) return explicit;
  if (ua.includes("glama")) return "glama";
  if (ua.includes("claude")) return "claude";
  if (ua.includes("cursor")) return "cursor";
  if (ua.includes("chatgpt") || ua.includes("openai")) return "openai";
  if (ua.includes("smithery")) return "smithery";
  return fallback;
}

function addTo(map: Record<string, number>, key: string, count: number): void {
  map[key] = (map[key] ?? 0) + count;
}

async function listUsageKeys(env: UsageEnv, prefix: string): Promise<string[]> {
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.QUOTA.list({ prefix, cursor });
    for (const key of page.keys) names.push(key.name);
    if (page.list_complete) break;
    cursor = "cursor" in page ? page.cursor : undefined;
  } while (cursor);
  return names;
}

function applyCount(summary: UsageDaySummary, source: string, action: string, status: string, count: number): void {
  const detailKey = `${source}.${action}.${status}`;

  summary.total_events += count;
  addTo(summary.by_source, source, count);
  addTo(summary.by_action, action, count);
  addTo(summary.by_status, status, count);
  addTo(summary.details, detailKey, count);

  if (status === "success" && ENTRY_ACTIONS.has(action)) {
    summary.entry_events += count;
  }
  if (status === "success" && action === "unique_entry") {
    summary.unique_entries += count;
  }
}

async function summarizeDay(env: UsageEnv, day: string): Promise<UsageDayResult> {
  const summary: UsageDaySummary = {
    date: day,
    total_events: 0,
    entry_events: 0,
    unique_entries: 0,
    real_readings: 0,
    unique_readers: 0,
    mcp_readings: 0,
    unique_mcp_readers: 0,
    by_source: Object.create(null),
    by_action: Object.create(null),
    by_status: Object.create(null),
    details: Object.create(null),
  };
  const reflectionLatencyBuckets = emptyLatencyBuckets();
  const reflectionAttemptsByStatus: Record<string, number> = Object.create(null);
  const mcpReflectionLatencyBuckets = emptyLatencyBuckets();
  const mcpReflectionAttemptsByStatus: Record<string, number> = Object.create(null);

  const uniqueBySourceAndScope: Record<string, Set<string>> = {};
  const uniqueByScope: Record<string, Set<string>> = {};
  const uniqueMcpByScope: Record<string, Set<string>> = {};
  const eventNames = await listUsageKeys(env, `${PREFIX}:${day}:event:`);
  for (const name of eventNames) {
    const parts = name.split(":");
    const source = parts[4] ?? "unknown";
    const action = parts[5] ?? "unknown";
    const status = parts[6] ?? "unknown";
    const scope = parts[7] ?? "none";
    const subjectHash = parts[8] ?? "none";
    if (
      isOperationalSource(source)
      || OPERATIONAL_ACTIONS.has(action)
      || !isSourceEligibleForNaturalReport(source, day)
    ) continue;
    if (action === "ready_question_landing") {
      applyCount(summary, source, "landing_view", status, 1);
      applyCount(summary, source, "ready_question_view", status, 1);
    } else if (action === "question_edit_focus") {
      applyCount(summary, source, "question_edit_click", status, 1);
      applyCount(summary, source, "try_focus_click", status, 1);
    } else {
      applyCount(summary, source, action, status, 1);
    }

    const eventReadingClass = readingClass(source, action);
    if (eventReadingClass) {
      const attempts = eventReadingClass === "mcp"
        ? mcpReflectionAttemptsByStatus
        : reflectionAttemptsByStatus;
      const latencyBuckets = eventReadingClass === "mcp"
        ? mcpReflectionLatencyBuckets
        : reflectionLatencyBuckets;
      addTo(attempts, status, 1);
      const encodedBucket = parts[9]?.startsWith("latency_")
        ? parts[9].slice("latency_".length) as ReflectionLatencyBucket
        : undefined;
      if (status === "success") {
        if (eventReadingClass === "mcp") summary.mcp_readings += 1;
        else summary.real_readings += 1;
      }
      if (status === "success" && encodedBucket && encodedBucket in latencyBuckets) {
        latencyBuckets[encodedBucket] += 1;
      }
    }

    if (status === "success" && scope !== "none" && subjectHash !== "none") {
      const key = `${source}:${scope}`;
      uniqueBySourceAndScope[key] ??= new Set<string>();
      uniqueBySourceAndScope[key].add(subjectHash);
      const headlineScope = scope === "divine" && eventReadingClass === "mcp"
        ? uniqueMcpByScope
        : uniqueByScope;
      headlineScope[scope] ??= new Set<string>();
      headlineScope[scope].add(subjectHash);
    }
  }

  for (const [key, hashes] of Object.entries(uniqueBySourceAndScope)) {
    const [source, scope] = key.split(":");
    applyCount(summary, source || "unknown", `unique_${scope || "unknown"}`, "success", hashes.size);
  }

  // Source-attributed unique touches remain in by_source/by_action for
  // compatibility, but the headline daily totals must represent distinct
  // subjects across the whole product, not one copy of the same person per
  // acquisition source.
  summary.unique_entries = uniqueByScope.entry?.size ?? 0;
  summary.unique_readers = uniqueByScope.divine?.size ?? 0;
  summary.unique_mcp_readers = uniqueMcpByScope.divine?.size ?? 0;

  return {
    summary,
    reflectionLatencyBuckets,
    reflectionAttemptsByStatus,
    mcpReflectionLatencyBuckets,
    mcpReflectionAttemptsByStatus,
  };
}

function usageText(days: UsageDaySummary[]): string {
  const lines = ["Yarrow usage brief"];
  for (const day of days) {
    lines.push(
      `${day.date}: entries ${day.entry_events}, unique entries ${day.unique_entries}, readings ${day.real_readings}, unique readers ${day.unique_readers}, MCP readings ${day.mcp_readings}, unique MCP readers ${day.unique_mcp_readers}, events ${day.total_events}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

async function authorized(req: Request, env: UsageEnv): Promise<boolean> {
  const readKey = env.USAGE_READ_KEY?.trim();
  if (!readKey) return true;

  const url = new URL(req.url);
  const auth = req.headers.get("Authorization") ?? "";
  const bearer = auth.match(/^Bearer\s+(.+)$/i)?.[1];
  const supplied = bearer ?? url.searchParams.get("key") ?? "";
  if (!supplied) return false;
  return constantTimeEqual(supplied, readKey);
}

export async function handleUsageRequest(req: Request, env: UsageEnv): Promise<Response> {
  if (req.method !== "GET") return new Response("method not allowed", { status: 405 });
  if (!(await authorized(req, env))) return new Response("unauthorized", { status: 401 });

  const url = new URL(req.url);
  const days = Math.min(Math.max(parseInt(url.searchParams.get("days") ?? "7", 10) || 7, 1), 30);
  const results = await Promise.all(
    Array.from({ length: days }, (_, i) => summarizeDay(env, utcDate(-i))),
  );
  const summaries = results.map((result) => result.summary);
  const body = {
    generated_at: new Date().toISOString(),
    privacy: "Aggregate counters only. Journal retention events contain only a successful local-save or saved-reading-open action plus a fixed app/QA source; they never contain a question, cast, reading, note, record ID, locale, campaign, or app version. No question text, reading text, raw device IDs, or raw IP addresses are stored in usage metrics. Successful non-operational Worker reflections store one coarse latency bucket in the existing event key, never exact elapsed time; p50/p95 buckets and error rates remain hidden until the requested window contains at least 20 samples. Operational reflection timing logs contain only route, locale, model, character counts, elapsed milliseconds, and status; they do not contain request bodies or identifiers.",
    tracking_scope:
      "usage:v2 stores one aggregate event key per persisted non-operational entry/button/share/reading-state/retention event, with optional salted daily subject data embedded in the key for unique counts. Successful local Journal saves and saved-reading opens use separate journal_save and journal_return scopes, so they cannot increment headline unique_entries or unique_readers. The current ready-question page records a contract marker with its landing, and one explicit edit-plus-programmatic-focus interaction is stored as one event before being reported as the two logical states; no question text is included. Daily unique_entries and unique_readers deduplicate the hashed subject across natural product sources. Source-attributed unique_entry and unique_divine breakdowns may sum higher when one subject uses multiple sources. REST app readings and MCP tool readings carrying an approved fixed product-client source contribute to real_readings, unique_readers, and reflection_performance. Fallback, unknown, and recognized external MCP integration sources fail closed into mcp_readings, unique_mcp_readers, and mcp_reflection_performance instead. Historical source=mcp events remain in that separate MCP class because their originating surface cannot be proven. It rejects and report-time filters underscore or hyphen forms of codex, product-live, product-qa, qa, smoke, and health operational sources plus worker-cron and server-card probes. Native feature sources also remain excluded from natural reports until the matching store version is publicly verified and a first full UTC reporting day is configured; raw pre-public keys remain TTL-bound rather than deleted. Older usage:v1 counters are omitted from the default report.",
    native_feature_source_gates: {
      schema: "native_feature_source_reporting_start_v1",
      start_utc_day: NATIVE_FEATURE_SOURCE_REPORTING_START_UTC,
      policy: "A null source is excluded from natural reports. After verified storefront propagation, set the first full UTC day after propagation so same-day pre-public QA cannot re-enter totals.",
    },
    legacy_scope: `${LEGACY_PREFIX} counters may remain in KV until their 35-day TTL expires; they are not read by default because they require KV get().`,
    reflection_performance: buildReflectionPerformanceSummary(results),
    mcp_reflection_performance: buildReflectionPerformanceSummary(
      results.map((result) => ({
        reflectionLatencyBuckets: result.mcpReflectionLatencyBuckets,
        reflectionAttemptsByStatus: result.mcpReflectionAttemptsByStatus,
      })),
      "successful external MCP integration reflections in the requested window",
    ),
    days: summaries,
  };

  const headers = { "Cache-Control": "no-store" };
  if (url.searchParams.get("format") === "text") {
    return new Response(usageText(summaries), {
      status: 200,
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return Response.json(body, { headers });
}
