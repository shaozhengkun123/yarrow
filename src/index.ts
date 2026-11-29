/**
 * Yarrow Oracle — thin proxy in front of the user's OpenAI-compatible LLM gateway.
 *
 * Endpoints:
 *   GET  /                  redirect to the source-first browser trial
 *   POST /api/entry         aggregate entry/click event beacon
 *   POST /api/divine        non-streaming JSON reply (used by iOS app)
 *   POST /api/divine/stream streaming SSE pass-through (used by iOS app)
 *   POST /mcp               MCP JSON-RPC 2.0 endpoint
 *   GET  /mcp               MCP capability probe
 *   GET  /server.json       MCP 注册表格式的服务元数据
 */

import SERVER_MANIFEST from "../server.json";
import { handleMcp } from "./mcp";
import { handleServerCard } from "./server_card";
import { LANDING_PAGE_HTML } from "./landing";
import { ORACLE_PROMPT } from "./prompt";
import { PRIVACY_HTML, TERMS_HTML } from "./legal";
import { hexagramByNum } from "./hexagram";
import { handleFeedbackRequest } from "./feedback";
import {
  detectClientKind,
  entrySubjectScope,
  handleUsageRequest,
  trackUsage,
} from "./usage";
import {
  expectedChangingHexagramNumber,
  ReflectionRequestError,
  normalizeDivineLocale,
  reflectionPublicError,
  requestReflection,
  requestReflectionStream,
} from "./reflection";

export interface Env {
  PROXY_URL: string;
  PROXY_KEY: string;
  FEEDBACK_RATE_KEY?: string;
  FEEDBACK_READ_KEY?: string;
  USAGE_READ_KEY?: string;
  HEALTH_READ_KEY?: string;
  FEISHU_WEBHOOK_URL?: string;
  MODEL: string;
  DAILY_LIMIT: string;
  QUOTA: KVNamespace;
  FEEDBACK?: KVNamespace;
  FEEDBACK_RATE?: KVNamespace;
}

interface DivineBody {
  device_id?: string;
  question?: string;
  hexagram?: any;
  moving_yao?: number;
  bian_num?: number;
  locale?: string;
}

interface EntryBody {
  source?: string;
  action?: string;
  device_id?: string;
}

interface DivineHealthResult {
  ok: boolean;
  checked_at: string;
  trigger: string;
  model: string;
  latency_ms: number;
  hexagram?: {
    num: number;
    name: string;
    changing_num?: number;
  };
  content_length?: number;
  content_preview?: string;
  status?: number;
  error?: string;
}

const ENTRY_ACTIONS = new Set([
  "landing_view",
  "guide_view",
  "reference_view",
  "ready_question_landing",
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
  "tarot_start",
  "tarot_preview_success",
  "tarot_reading_success",
  "tarot_failed",
  "share_click",
  "telegram_click",
  "app_store_click",
  "play_store_click",
  "support_click",
  "feedback_click",
  "journal_save_success",
  "saved_reading_opened",
]);

const ENTRY_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
};

interface QuotaResult {
  ok: boolean;
  used: number;
  limit: number;
  degraded?: boolean;
}

interface QuotaCheck {
  ok: boolean;
  key: string;
  current: number;
  limit: number;
  degraded?: boolean;
}

function quotaHeaders(quota: QuotaResult): Record<string, string> {
  return {
    "X-Quota-Used": String(quota.used),
    "X-Quota-Limit": String(quota.limit),
    ...(quota.degraded ? { "X-Quota-Degraded": "true" } : {}),
  };
}

function divineHeaders(quota?: QuotaResult): Record<string, string> {
  return {
    "Cache-Control": "no-store",
    ...(quota ? quotaHeaders(quota) : {}),
  };
}

function reflectionErrorResponse(error: ReflectionRequestError, quota: QuotaResult): Response {
  return Response.json(reflectionPublicError(error), {
    status: error.httpStatus,
    headers: divineHeaders(quota),
  });
}

function safeErrorName(error: unknown): string {
  return error instanceof Error ? error.name : "UnknownError";
}

function utcDayKey(deviceId: string): string {
  const d = new Date();
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${deviceId}:${yyyy}${mm}${dd}`;
}

function normalizeEntryLabel(value: string | null | undefined, fallback: string): string {
  const normalized = (value ?? fallback)
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return normalized || fallback;
}

function entrySource(body: EntryBody, url: URL): string {
  return normalizeEntryLabel(
    body.source ?? url.searchParams.get("source") ?? url.searchParams.get("ref") ?? url.searchParams.get("utm_source"),
    "web",
  );
}

async function parseEntryBody(req: Request): Promise<EntryBody> {
  try {
    const text = await req.text();
    if (!text.trim()) return {};
    return JSON.parse(text);
  } catch {
    return {};
  }
}

async function handleEntryRequest(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: ENTRY_CORS_HEADERS });
  if (req.method !== "POST") return new Response("method not allowed", { status: 405, headers: ENTRY_CORS_HEADERS });

  const url = new URL(req.url);
  const body = await parseEntryBody(req);
  const action = normalizeEntryLabel(body.action, "landing_view");
  if (!ENTRY_ACTIONS.has(action)) {
    return new Response(null, { status: 204, headers: ENTRY_CORS_HEADERS });
  }

  const source = entrySource(body, url);
  const subjectId = typeof body.device_id === "string" ? body.device_id.trim().slice(0, 128) : "";
  trackUsage(env, ctx, {
    source,
    action,
    subject: subjectId
      ? { scope: entrySubjectScope(action), id: subjectId }
      : undefined,
  });

  return new Response(null, { status: 204, headers: ENTRY_CORS_HEADERS });
}

function quotaSnapshot(check: QuotaCheck): QuotaResult {
  return {
    ok: check.ok,
    used: check.current,
    limit: check.limit,
    degraded: check.degraded,
  };
}

async function precheckQuota(env: Env, deviceId: string): Promise<QuotaCheck> {
  const limit = parseInt(env.DAILY_LIMIT, 10) || 30;
  const key = utcDayKey(deviceId);
  let current = 0;
  try {
    current = parseInt((await env.QUOTA.get(key)) ?? "0", 10);
  } catch (error) {
    console.log(JSON.stringify({ level: "warn", event: "quota_read_failed", error_name: safeErrorName(error) }));
    return { ok: true, key, current: 0, limit, degraded: true };
  }
  return { ok: current < limit, key, current, limit };
}

async function commitQuota(env: Env, check: QuotaCheck): Promise<QuotaResult> {
  if (check.degraded) return quotaSnapshot(check);
  const used = check.current + 1;
  try {
    await env.QUOTA.put(check.key, String(used), { expirationTtl: 60 * 60 * 36 });
  } catch (error) {
    console.log(JSON.stringify({ level: "warn", event: "quota_write_failed", error_name: safeErrorName(error) }));
    return { ok: true, used: check.current, limit: check.limit, degraded: true };
  }
  return { ok: true, used, limit: check.limit };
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

async function authorizedHealthRequest(req: Request, env: Env): Promise<boolean> {
  const readKey = (env.HEALTH_READ_KEY ?? env.USAGE_READ_KEY ?? "").trim();
  if (!readKey) return false;

  const url = new URL(req.url);
  const auth = req.headers.get("Authorization") ?? "";
  const bearer = auth.match(/^Bearer\s+(.+)$/i)?.[1];
  const supplied = bearer ?? url.searchParams.get("key") ?? "";
  if (!supplied) return false;
  return constantTimeEqual(supplied, readKey);
}

function syntheticDivineBody(): DivineBody {
  const hexagram = hexagramByNum(58);
  const changing = hexagramByNum(43);
  if (!hexagram) throw new Error("health hexagram data missing");

  return {
    device_id: "yarrow_worker_health",
    question: "健康检查：请确认 Contivo 占卜师解读链路可用，并保持回应简短。",
    hexagram,
    moving_yao: 1,
    bian_num: changing?.num,
    locale: "zh",
  };
}

function healthUsageSource(trigger: string): string {
  return trigger === "cron" ? "worker_cron" : "health_endpoint";
}

async function notifyFeishuWebhook(env: Env, result: DivineHealthResult): Promise<void> {
  const webhook = env.FEISHU_WEBHOOK_URL?.trim();
  if (!webhook || result.ok) return;

  const text = [
    "Yarrow Worker divine health failed",
    `checked_at: ${result.checked_at}`,
    `trigger: ${result.trigger}`,
    `model: ${result.model}`,
    result.status ? `status: ${result.status}` : "",
    result.error ? `error: ${result.error.slice(0, 500)}` : "",
  ].filter(Boolean).join("\n");

  try {
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        msg_type: "text",
        content: { text },
      }),
    });
    if (!response.ok) {
      console.log(JSON.stringify({
        level: "warn",
        event: "health_feishu_webhook_failed",
        status: response.status,
      }));
    }
  } catch (error) {
    console.log(JSON.stringify({
      level: "warn",
      event: "health_feishu_webhook_exception",
      error_name: safeErrorName(error),
    }));
  }
}

async function runDivineHealthCheck(
  env: Env,
  ctx: ExecutionContext | undefined,
  trigger: string,
): Promise<DivineHealthResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const body = syntheticDivineBody();
  const source = healthUsageSource(trigger);
  const hexagram = {
    num: body.hexagram?.num,
    name: body.hexagram?.name,
    changing_num: body.bian_num,
  };

  try {
    const reflection = await requestReflection(env, {
      route: "health",
      question: body.question ?? "",
      primaryNumber: body.hexagram.num,
      changingNumber: body.bian_num,
      moving: body.moving_yao ? [body.moving_yao] : [],
      locale: normalizeDivineLocale(body.locale),
    }, { maxTokensOverride: 700 });

    const result: DivineHealthResult = {
      ok: true,
      checked_at: checkedAt,
      trigger,
      model: env.MODEL,
      latency_ms: reflection.totalMs,
      hexagram,
      content_length: reflection.outputChars,
      content_preview: reflection.content.slice(0, 180),
    };
    trackUsage(env, ctx, { source, action: "health_divine", status: "success" });
    const { content_preview: _contentPreview, ...logSafeResult } = result;
    console.log(JSON.stringify({ level: "info", event: "health_divine_ok", ...logSafeResult }));
    return result;
  } catch (error) {
    const reflectionError = error instanceof ReflectionRequestError ? error : undefined;
    const result: DivineHealthResult = {
      ok: false,
      checked_at: checkedAt,
      trigger,
      model: env.MODEL,
      latency_ms: Date.now() - started,
      hexagram,
      status: reflectionError?.upstreamStatus,
      error: reflectionError?.code ?? "health_check_failed",
    };
    trackUsage(env, ctx, {
      source,
      action: "health_divine",
      status: reflectionError ? "upstream_error" : "error",
    });
    console.log(JSON.stringify({ level: "error", event: "health_divine_failed", ...result }));
    await notifyFeishuWebhook(env, result);
    return result;
  }
}

async function handleHealthDivineRequest(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  if (req.method !== "GET" && req.method !== "POST") {
    return new Response("method not allowed", { status: 405 });
  }
  if (!(env.HEALTH_READ_KEY ?? env.USAGE_READ_KEY)?.trim()) {
    return Response.json({ ok: false, error: "health_read_key_not_configured" }, { status: 503 });
  }
  if (!(await authorizedHealthRequest(req, env))) {
    return new Response("unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const result = await runDivineHealthCheck(env, ctx, "manual");
  return Response.json(result, {
    status: result.ok ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runDivineHealthCheck(env, ctx, "cron"));
  },

  async fetch(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/api/usage") return handleUsageRequest(req, env);
    if (url.pathname === "/api/feedback" || url.pathname.startsWith("/api/feedback/")) {
      return handleFeedbackRequest(req, env);
    }
    if (url.pathname === "/api/entry") return handleEntryRequest(req, env, ctx);
    if (url.pathname === "/api/health/divine") return handleHealthDivineRequest(req, env, ctx);
    if (url.pathname === "/prompt") {
      return new Response(JSON.stringify({ key: "oracle", prompt: ORACLE_PROMPT }, null, 2), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=600" },
      });
    }
    if (req.method === "GET" && url.pathname === "/privacy") {
      return new Response(PRIVACY_HTML, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
    }
    if (req.method === "GET" && url.pathname === "/terms") {
      return new Response(TERMS_HTML, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
    }
    if (req.method === "GET" && (url.pathname === "/install" || url.pathname === "/landing")) {
      return new Response(LANDING_PAGE_HTML, {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" },
      });
    }
    if (url.pathname === "/mcp") return handleMcp(req, env, ctx);
    if (req.method === "GET" && url.pathname === "/server.json") {
      // MCP 注册表格式元数据；目录平台按这个文件抓名称与接入方式。
      return new Response(JSON.stringify(SERVER_MANIFEST, null, 2), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=3600" },
      });
    }
    if (url.pathname === "/.well-known/mcp/server-card.json") {
      trackUsage(env, ctx, {
        source: detectClientKind(req, "mcp"),
        action: "server_card",
      });
      return handleServerCard(req);
    }

    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      return new Response(null, {
        status: 302,
        headers: {
          "Location": "https://yarrow.pages.dev/r/?ref=worker_root",
          "Cache-Control": "no-store",
          "Referrer-Policy": "strict-origin-when-cross-origin",
        },
      });
    }

    const isStream = url.pathname === "/api/divine/stream";
    const isDivineEndpoint = url.pathname === "/api/divine" || isStream;
    if (isDivineEndpoint && req.method !== "POST") {
      return new Response("method not allowed", { status: 405, headers: divineHeaders() });
    }
    if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
    if (!isDivineEndpoint) return new Response("not found", { status: 404 });
    const source = detectClientKind(req, "app");
    const action = isStream ? "api_divine_stream" : "api_divine";

    let body: DivineBody;
    try {
      body = await req.json();
    } catch {
      trackUsage(env, ctx, {
        source,
        action,
        status: "invalid_json",
      });
      return Response.json({ error: "invalid_json", retryable: false }, {
        status: 400,
        headers: divineHeaders(),
      });
    }

    const deviceId = typeof body.device_id === "string" ? body.device_id.trim() : "";
    const primaryNumber = body.hexagram?.num;
    const movingYao = body.moving_yao;
    const rawChangingNumber = body.bian_num;
    const hasChanging = rawChangingNumber !== undefined
      && rawChangingNumber !== null
      && rawChangingNumber !== 0
      && rawChangingNumber !== primaryNumber;
    const changingNumber = hasChanging ? rawChangingNumber : undefined;
    const invalidPrimary = !Number.isInteger(primaryNumber) || !hexagramByNum(primaryNumber);
    const invalidChanging = changingNumber !== undefined
      && (!Number.isInteger(changingNumber) || !hexagramByNum(changingNumber));
    const invalidMoving = movingYao !== undefined
      && movingYao !== 0
      && (!Number.isInteger(movingYao) || movingYao < 1 || movingYao > 6);
    const moving = movingYao ? [movingYao] : [];
    let invalidRelationship = false;
    if (!invalidPrimary && !invalidChanging && !invalidMoving) {
      invalidRelationship = expectedChangingHexagramNumber(primaryNumber, moving) !== changingNumber;
    }

    if (!deviceId || invalidPrimary || invalidChanging || invalidMoving || invalidRelationship) {
      trackUsage(env, ctx, {
        source,
        action,
        status: "invalid_request",
      });
      return Response.json({
        error: "invalid_request",
        retryable: false,
        message: "device_id and a canonical primary/moving/changing hexagram relationship are required",
      }, {
        status: 400,
        headers: divineHeaders(),
      });
    }

    const quotaCheck = await precheckQuota(env, deviceId);
    if (!quotaCheck.ok) {
      const quota = quotaSnapshot(quotaCheck);
      trackUsage(env, ctx, {
        source,
        action,
        status: "daily_limit",
      });
      return Response.json(
        { error: "daily_limit", retryable: false, used: quota.used, limit: quota.limit },
        { status: 429, headers: divineHeaders(quota) },
      );
    }

    const locale = normalizeDivineLocale(body.locale);
    const reflectionRequest = {
      route: isStream ? "rest_stream" as const : "rest" as const,
      question: typeof body.question === "string" ? body.question : "",
      primaryNumber,
      changingNumber,
      moving,
      locale,
    };

    try {
      if (isStream) {
        const reflection = await requestReflectionStream(env, reflectionRequest, { signal: req.signal });
        const completionTask = reflection.completion.then(async (completed) => {
          const quota = completed.ok ? await commitQuota(env, quotaCheck) : quotaSnapshot(quotaCheck);
          trackUsage(env, ctx, {
            source,
            action,
            status: completed.ok
              ? "success"
              : completed.status === "request_cancelled"
                ? "cancelled"
                : "upstream_error",
            latencyMs: completed.ok ? completed.totalMs : undefined,
            subject: completed.ok ? { scope: "divine", id: deviceId } : undefined,
          });
          return quota;
        });
        if (ctx) ctx.waitUntil(completionTask);
        else void completionTask;
        return new Response(reflection.body, {
          status: 200,
          headers: {
            ...divineHeaders(quotaSnapshot(quotaCheck)),
            "X-Quota-Commit": "on-success",
            "Content-Type": reflection.contentType,
          },
        });
      }

      const reflection = await requestReflection(env, reflectionRequest, { signal: req.signal });
      const quota = await commitQuota(env, quotaCheck);
      trackUsage(env, ctx, {
        source,
        action,
        latencyMs: reflection.totalMs,
        subject: { scope: "divine", id: deviceId },
      });
      return Response.json({
        content: reflection.content,
        quota: { used: quota.used, limit: quota.limit, degraded: quota.degraded || undefined },
      }, {
        headers: divineHeaders(quota),
      });
    } catch (error) {
      const reflectionError = error instanceof ReflectionRequestError
        ? error
        : new ReflectionRequestError("upstream_network_error", { httpStatus: 502, retryable: true });
      trackUsage(env, ctx, {
        source,
        action,
        status: reflectionError.code === "request_cancelled" ? "cancelled" : "upstream_error",
      });
      return reflectionErrorResponse(reflectionError, quotaSnapshot(quotaCheck));
    }
  },
};
