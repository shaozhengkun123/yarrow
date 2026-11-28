// Minimal MCP server (JSON-RPC 2.0 over HTTP) for Yarrow Oracle.
// Spec: https://modelcontextprotocol.io/specification/2025-03-26/

import {
  castHexagram,
  compactHexagram,
  displayableYilinEntries,
  hexagramByNum,
  yilinEntry,
  type Hexagram,
} from "./hexagram";
import { detectClientKind, trackUsage } from "./usage";
import {
  DIVINE_LOCALES,
  ReflectionRequestError,
  normalizeDivineLocale,
  reflectionPublicError,
  requestReflection,
} from "./reflection";
import { TAROT_SOURCE, castTarot } from "./tarot";
import { requestTarotReflection } from "./tarot_reflection";
import { requestTwoLensesReflection } from "./twin_reflection";

export interface McpEnv {
  PROXY_URL: string;
  PROXY_KEY: string;
  USAGE_READ_KEY?: string;
  MODEL: string;
  DAILY_LIMIT: string;
  QUOTA: KVNamespace;
}

interface JsonRpcReq {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: any;
}

const PROTOCOL_VERSION = "2025-03-26";

const TOOLS = [
  {
    name: "cast_hexagram",
    description:
      "Cast a hexagram for an I-Ching consultation. Returns the primary hexagram, the six lines (6=old yin, 7=young yang, 8=young yin, 9=old yang from bottom to top), any moving lines, and the changing hexagram if there are moving lines. Pass `seed` to make the cast deterministic (useful for testing or for reproducing a reading).",
    inputSchema: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "The question being asked (not used for casting, returned in result for context).",
        },
        method: {
          type: "string",
          enum: ["coins", "yarrow", "random"],
          default: "coins",
          description:
            "coins = three-coin toss (most common); yarrow = traditional 50-stalk probabilities; random = uniformly pick one of the 64 hexagrams with no moving lines.",
        },
        seed: {
          type: ["string", "number"],
          description: "Optional seed for deterministic casting.",
        },
      },
      required: [],
    },
  },
  {
    name: "lookup_hexagram",
    description:
      "Return the full classical sources for a hexagram by its number (1–64): judgment (卦辞), image (大象), Tuan commentary, Zhu Xi 周易本义, Yang Tian Cai modern explanation, Contivo Oracle's separately labelled Chinese reading aid, and historical anecdote — with available Chinese and English source material.",
    inputSchema: {
      type: "object",
      properties: {
        number: {
          type: "integer",
          minimum: 1,
          maximum: 64,
          description: "Hexagram number 1-64 in King Wen sequence.",
        },
        locale: {
          type: "string",
          enum: ["en", "zh", "both"],
          default: "both",
        },
        compact: {
          type: "boolean",
          default: false,
          description: "If true, omit authorities (long classical commentary). Returns only structural fields.",
        },
      },
      required: ["number"],
    },
  },
  {
    name: "lookup_yilin",
    description:
      "Look up the 焦氏易林 verse for a primary hexagram changing into another hexagram. This is a local classical-source lookup, not an AI reading.",
    inputSchema: {
      type: "object",
      properties: {
        primary_number: {
          type: "integer",
          minimum: 1,
          maximum: 64,
          description: "Primary hexagram number 1-64.",
        },
        changing_number: {
          type: "integer",
          minimum: 1,
          maximum: 64,
          description: "Changing hexagram number 1-64.",
        },
      },
      required: ["primary_number", "changing_number"],
    },
  },
  {
    name: "cast_tarot",
    description:
      "Draw one upright Major Arcana card for reflection. Uses a deterministic one-card Waite-Smith Major Arcana method and returns a selected source excerpt from Arthur Edward Waite's public-domain 1910/1922 text. Pass `seed` to reproduce the same draw.",
    inputSchema: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "The question being reflected on (not used to influence the draw).",
        },
        seed: {
          type: ["string", "number"],
          description: "Optional deterministic draw seed.",
        },
      },
      required: [],
    },
  },
  {
    name: "divine",
    description:
      "Ask the I Ching. See your next step. Cast a hexagram, show the classical sources first, then offer a thoughtful reflection grounded in those sources. Sources first. Reflection, not prediction. The divine name remains stable for oracle/divination client compatibility. Supports English, Chinese, Japanese, Korean, Spanish, French, German, Portuguese, Italian, Russian, Arabic, Hindi, Indonesian, and English+Chinese bilingual output. Daily quota: 30 completed readings per device_id (or per anonymous IP if no device_id is supplied); timeout, provider failure, incomplete response, and cancellation do not consume it.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "The question to consult on." },
        method: { type: "string", enum: ["coins", "yarrow", "random"], default: "coins" },
        locale: { type: "string", enum: DIVINE_LOCALES, default: "en" },
        device_id: {
          type: "string",
          description: "Optional opaque identifier for quota tracking. If omitted, IP-derived.",
        },
        seed: { type: ["string", "number"], description: "Deterministic cast seed." },
      },
      required: ["question"],
    },
  },
  {
    name: "tarot_reading",
    description:
      "Ask one real question through a single upright Waite-Smith Major Arcana card. Returns a direct calibrated answer first, the named card and bound Arthur Edward Waite 1910 source excerpt, a practical reality check, and one observable next step. No reversals, astrology, redraw loop, or guaranteed prediction. Daily quota is shared with completed divine and Two Lenses readings.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "The real question to reflect on." },
        locale: { type: "string", enum: DIVINE_LOCALES, default: "en" },
        device_id: {
          type: "string",
          description: "Optional opaque identifier for quota tracking. If omitted, IP-derived.",
        },
        seed: { type: ["string", "number"], description: "Deterministic Tarot draw seed." },
      },
      required: ["question"],
    },
  },
  {
    name: "two_lenses",
    description:
      "Bring one real question to two independent symbolic traditions: a source-first I-Ching cast and one upright Waite-Smith Major Arcana card. Returns a clear calibrated answer first, then five grounded sections covering the I Ching lens, Tarot lens, shared themes, different emphasis, and next step. Direction without guaranteed prediction or mutual-confirmation claims. Daily quota is shared with completed divine readings.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "The same real question for both lenses." },
        method: { type: "string", enum: ["coins", "yarrow", "random"], default: "coins" },
        locale: { type: "string", enum: DIVINE_LOCALES, default: "en" },
        device_id: {
          type: "string",
          description: "Optional opaque identifier for quota tracking. If omitted, IP-derived.",
        },
        iching_seed: { type: ["string", "number"], description: "Deterministic I-Ching cast seed." },
        tarot_seed: { type: ["string", "number"], description: "Deterministic Tarot draw seed." },
      },
      required: ["question"],
    },
  },
];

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

interface McpToolPublicError {
  error: string;
  retryable: boolean;
  used?: number;
  limit?: number;
  upstream_status?: number;
}

class McpToolError extends Error {
  readonly payload: McpToolPublicError;

  constructor(payload: McpToolPublicError) {
    super(payload.error);
    this.name = "McpToolError";
    this.payload = payload;
  }
}

function safeErrorName(error: unknown): string {
  return error instanceof Error ? error.name : "UnknownError";
}

function utcDayKey(scope: string, id: string): string {
  const d = new Date();
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${scope}:${id}:${yyyy}${mm}${dd}`;
}

function quotaSnapshot(check: QuotaCheck): QuotaResult {
  return {
    ok: check.ok,
    used: check.current,
    limit: check.limit,
    degraded: check.degraded,
  };
}

async function precheckQuota(
  env: McpEnv,
  scope: string,
  id: string,
): Promise<QuotaCheck> {
  const limit = parseInt(env.DAILY_LIMIT, 10) || 30;
  const key = utcDayKey(scope, id);
  let current = 0;
  try {
    current = parseInt((await env.QUOTA.get(key)) ?? "0", 10);
  } catch (error) {
    console.log(JSON.stringify({ level: "warn", event: "mcp_quota_read_failed", error_name: safeErrorName(error) }));
    return { ok: true, key, current: 0, limit, degraded: true };
  }
  return { ok: current < limit, key, current, limit };
}

async function commitQuota(env: McpEnv, check: QuotaCheck): Promise<QuotaResult> {
  if (check.degraded) return quotaSnapshot(check);
  const used = check.current + 1;
  try {
    await env.QUOTA.put(check.key, String(used), { expirationTtl: 60 * 60 * 36 });
  } catch (error) {
    console.log(JSON.stringify({ level: "warn", event: "mcp_quota_write_failed", error_name: safeErrorName(error) }));
    return { ok: true, used: check.current, limit: check.limit, degraded: true };
  }
  return { ok: true, used, limit: check.limit };
}

function pickAuthorityText(
  h: Hexagram,
  locale: "en" | "zh" | "both",
): Record<string, string | null> {
  const zh = h.authorities ?? {};
  const en = h.authorities_en ?? {};
  if (locale === "zh") return zh;
  if (locale === "en") return en;
  const merged: Record<string, string | null> = {};
  const keys = new Set([...Object.keys(zh), ...Object.keys(en)]);
  for (const k of keys) {
    if (zh[k] && en[k]) merged[k] = `${en[k]}\n\n— ${zh[k]}`;
    else merged[k] = (en[k] ?? zh[k]) as string;
  }
  return merged;
}

const CANONICAL_ENGLISH_NAMES: Record<number, { pinyin: string; title: string }> = {
  1: { pinyin: "Qian", title: "The Creative" }, 2: { pinyin: "Kun", title: "The Receptive" },
  3: { pinyin: "Zhun", title: "Difficulty at the Beginning" }, 4: { pinyin: "Meng", title: "Youthful Folly" },
  5: { pinyin: "Xu", title: "Waiting" }, 6: { pinyin: "Song", title: "Conflict" },
  7: { pinyin: "Shi", title: "The Army" }, 8: { pinyin: "Bi", title: "Holding Together" },
  9: { pinyin: "Xiao Xu", title: "Small Taming" }, 10: { pinyin: "Lu", title: "Treading" },
  11: { pinyin: "Tai", title: "Peace" }, 12: { pinyin: "Pi", title: "Standstill" },
  13: { pinyin: "Tong Ren", title: "Fellowship" }, 14: { pinyin: "Da You", title: "Great Possession" },
  15: { pinyin: "Qian", title: "Modesty" }, 16: { pinyin: "Yu", title: "Enthusiasm" },
  17: { pinyin: "Sui", title: "Following" }, 18: { pinyin: "Gu", title: "Work on the Decayed" },
  19: { pinyin: "Lin", title: "Approach" }, 20: { pinyin: "Guan", title: "Contemplation" },
  21: { pinyin: "Shi He", title: "Biting Through" }, 22: { pinyin: "Bi", title: "Grace" },
  23: { pinyin: "Bo", title: "Splitting Apart" }, 24: { pinyin: "Fu", title: "Return" },
  25: { pinyin: "Wu Wang", title: "Innocence" }, 26: { pinyin: "Da Xu", title: "Great Taming" },
  27: { pinyin: "Yi", title: "Nourishment" }, 28: { pinyin: "Da Guo", title: "Great Exceeding" },
  29: { pinyin: "Kan", title: "The Abysmal Water" }, 30: { pinyin: "Li", title: "The Clinging Fire" },
  31: { pinyin: "Xian", title: "Influence" }, 32: { pinyin: "Heng", title: "Duration" },
  33: { pinyin: "Dun", title: "Retreat" }, 34: { pinyin: "Da Zhuang", title: "Great Power" },
  35: { pinyin: "Jin", title: "Progress" }, 36: { pinyin: "Ming Yi", title: "Darkening of the Light" },
  37: { pinyin: "Jia Ren", title: "The Family" }, 38: { pinyin: "Kui", title: "Opposition" },
  39: { pinyin: "Jian", title: "Obstruction" }, 40: { pinyin: "Jie", title: "Deliverance" },
  41: { pinyin: "Sun", title: "Decrease" }, 42: { pinyin: "Yi", title: "Increase" },
  43: { pinyin: "Guai", title: "Breakthrough" }, 44: { pinyin: "Gou", title: "Coming to Meet" },
  45: { pinyin: "Cui", title: "Gathering Together" }, 46: { pinyin: "Sheng", title: "Pushing Upward" },
  47: { pinyin: "Kun", title: "Oppression" }, 48: { pinyin: "Jing", title: "The Well" },
  49: { pinyin: "Ge", title: "Revolution" }, 50: { pinyin: "Ding", title: "The Cauldron" },
  51: { pinyin: "Zhen", title: "The Arousing Thunder" }, 52: { pinyin: "Gen", title: "Keeping Still Mountain" },
  53: { pinyin: "Jian", title: "Gradual Progress" }, 54: { pinyin: "Gui Mei", title: "The Marrying Maiden" },
  55: { pinyin: "Feng", title: "Abundance" }, 56: { pinyin: "Lu", title: "The Wanderer" },
  57: { pinyin: "Xun", title: "The Gentle Wind" }, 58: { pinyin: "Dui", title: "The Joyous Lake" },
  59: { pinyin: "Huan", title: "Dispersion" }, 60: { pinyin: "Jie", title: "Limitation" },
  61: { pinyin: "Zhong Fu", title: "Inner Truth" }, 62: { pinyin: "Xiao Guo", title: "Small Exceeding" },
  63: { pinyin: "Ji Ji", title: "After Completion" }, 64: { pinyin: "Wei Ji", title: "Before Completion" },
};

function sourcePreviewEnglish(h: Hexagram): string | null {
  const text = h.authorities_en?.yangtiancai_yiwen ?? h.authorities_en?.baihua_note ?? null;
  if (!text) return null;
  const canonical = CANONICAL_ENGLISH_NAMES[h.num];
  const preview = text.split(/\n\s*\n/).slice(0, 2).join("\n\n").slice(0, 1800);
  if (!canonical) return preview;
  const legacyTitle = preview.match(/^([^\n.]+)\s*\(([^)]+)\)/);
  if (legacyTitle?.[2].trim().toLowerCase() === canonical.title.toLowerCase()) {
    return preview.replace(legacyTitle[0], `${canonical.title} (${canonical.pinyin})`);
  }
  return preview;
}

function plainLanguageExcerpt(
  h: Hexagram,
  locale: "zh" | "en",
  maxCharacters = 280,
): string | null {
  const text = locale === "zh"
    ? h.plain_language_zh
    : h.authorities_en?.yangtiancai_yiwen;
  if (!text) return null;
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  const characters = Array.from(cleaned);
  if (characters.length <= maxCharacters) return cleaned;
  return `${characters.slice(0, maxCharacters - 1).join("").trimEnd()}…`;
}

function rpcError(id: any, code: number, message: string, data?: any) {
  return Response.json({ jsonrpc: "2.0", id, error: { code, message, data } });
}

function rpcResult(id: any, result: any) {
  return Response.json({ jsonrpc: "2.0", id, result });
}

function asTextContent(payload: any) {
  return {
    content: [
      {
        type: "text",
        text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2),
      },
    ],
  };
}

interface ToolCallOutcome {
  payload: any;
  latencyMs?: number;
}

async function handleToolCall(
  env: McpEnv,
  clientIp: string,
  name: string,
  args: any,
  signal?: AbortSignal,
): Promise<ToolCallOutcome> {
  if (name === "cast_hexagram") {
    const method = (args?.method as "coins" | "yarrow" | "random") ?? "coins";
    const seed = args?.seed;
    const result = castHexagram(method, seed);
    return { payload: asTextContent({
      question: args?.question,
      method: result.method,
      lines: result.lines,
      moving: result.moving,
      hexagram: {
        num: result.hexagram.num,
        name: result.hexagram.name,
        unicode: result.hexagram.unicode,
        english_name: CANONICAL_ENGLISH_NAMES[result.hexagram.num]?.title ?? null,
        english_pinyin: CANONICAL_ENGLISH_NAMES[result.hexagram.num]?.pinyin ?? null,
        guaci: result.hexagram.guaci,
        daxiang: result.hexagram.daxiang,
      },
      source_preview: {
        english_translation: sourcePreviewEnglish(result.hexagram),
        original_judgment: result.hexagram.guaci,
        original_image: result.hexagram.daxiang,
        plain_language: {
          zh: plainLanguageExcerpt(result.hexagram, "zh"),
          en: plainLanguageExcerpt(result.hexagram, "en"),
          source: {
            zh: "yarrow_reader_aid",
            en: "yang_tian_cai_translation",
          },
        },
      },
      changing_hexagram: result.changing_hexagram
        ? {
            num: result.changing_hexagram.num,
            name: result.changing_hexagram.name,
            unicode: result.changing_hexagram.unicode,
          }
        : null,
      yilin: yilinEntry(result.hexagram, result.changing_hexagram) ?? null,
    }) };
  }

  if (name === "lookup_hexagram") {
    const num = args?.number;
    if (!Number.isInteger(num) || num < 1 || num > 64) {
      throw new Error("number must be an integer in [1, 64]");
    }
    const h = hexagramByNum(num);
    if (!h) throw new Error(`hexagram ${num} not found`);
    if (args?.compact) return { payload: asTextContent(compactHexagram(h)) };
    const locale = (args?.locale as "en" | "zh" | "both") ?? "both";
    return { payload: asTextContent({
      ...compactHexagram(h),
      authorities: pickAuthorityText(h, locale),
      yilin: displayableYilinEntries(h),
    }) };
  }

  if (name === "lookup_yilin") {
    const primaryNumber = args?.primary_number;
    const changingNumber = args?.changing_number;
    if (!Number.isInteger(primaryNumber) || primaryNumber < 1 || primaryNumber > 64) {
      throw new Error("primary_number must be an integer in [1, 64]");
    }
    if (!Number.isInteger(changingNumber) || changingNumber < 1 || changingNumber > 64) {
      throw new Error("changing_number must be an integer in [1, 64]");
    }
    const primary = hexagramByNum(primaryNumber);
    const changing = hexagramByNum(changingNumber);
    if (!primary || !changing) throw new Error("hexagram not found");
    return { payload: asTextContent({
      primary: compactHexagram(primary),
      changing: compactHexagram(changing),
      yilin: yilinEntry(primary, changing) ?? null,
    }) };
  }

  if (name === "cast_tarot") {
    const draw = castTarot(args?.seed);
    return { payload: asTextContent({
      question: args?.question,
      method: draw.method,
      card: {
        number: draw.card.number,
        roman: draw.card.roman,
        name_en: draw.card.nameEn,
        name_zh: draw.card.nameZh,
        source_meaning_en: draw.card.sourceMeaningEn,
        keywords_zh: draw.card.keywordsZh,
      },
      source: TAROT_SOURCE,
      redraw: false,
    }) };
  }

  if (name === "divine") {
    const question = (args?.question ?? "").toString().trim();
    if (!question) throw new Error("question is required");
    const method = (args?.method as "coins" | "yarrow" | "random") ?? "coins";
    const locale = normalizeDivineLocale(args?.locale);
    const deviceId = args?.device_id?.toString();
    const quotaScope = deviceId ? "mcp" : "mcp_ip";
    const quotaId = deviceId ?? clientIp;
    const quotaCheck = await precheckQuota(env, quotaScope, quotaId);
    if (!quotaCheck.ok) {
      throw new McpToolError({
        error: "daily_limit",
        retryable: false,
        used: quotaCheck.current,
        limit: quotaCheck.limit,
      });
    }
    const cast = castHexagram(method, args?.seed);
    const reflection = await requestReflection(env, {
      route: "mcp",
      question,
      primaryNumber: cast.hexagram.num,
      changingNumber: cast.changing_hexagram?.num,
      moving: cast.moving,
      locale,
    }, { signal });
    const quota = await commitQuota(env, quotaCheck);
    return { payload: asTextContent({
      question,
      method: cast.method,
      lines: cast.lines,
      moving: cast.moving,
      hexagram: {
        num: cast.hexagram.num,
        name: cast.hexagram.name,
        unicode: cast.hexagram.unicode,
      },
      changing_hexagram: cast.changing_hexagram
        ? {
            num: cast.changing_hexagram.num,
            name: cast.changing_hexagram.name,
            unicode: cast.changing_hexagram.unicode,
          }
        : null,
      yilin: yilinEntry(cast.hexagram, cast.changing_hexagram) ?? null,
      reading: reflection.content,
      quota: { used: quota.used, limit: quota.limit, degraded: quota.degraded || undefined },
    }), latencyMs: reflection.totalMs };
  }

  if (name === "tarot_reading") {
    const question = (args?.question ?? "").toString().trim();
    if (!question) throw new Error("question is required");
    const locale = normalizeDivineLocale(args?.locale);
    const deviceId = args?.device_id?.toString();
    const quotaScope = deviceId ? "mcp" : "mcp_ip";
    const quotaId = deviceId ?? clientIp;
    const quotaCheck = await precheckQuota(env, quotaScope, quotaId);
    if (!quotaCheck.ok) {
      throw new McpToolError({ error: "daily_limit", retryable: false, used: quotaCheck.current, limit: quotaCheck.limit });
    }
    const tarot = castTarot(args?.seed);
    const reflection = await requestTarotReflection(env, {
      route: "mcp_tarot",
      question,
      tarotNumber: tarot.card.number,
      locale,
    }, { signal });
    const quota = await commitQuota(env, quotaCheck);
    return { payload: asTextContent({
      question,
      method: "tarot_one_lens",
      tarot: {
        method: tarot.method,
        card: {
          number: tarot.card.number,
          roman: tarot.card.roman,
          name_en: tarot.card.nameEn,
          name_zh: tarot.card.nameZh,
          source_meaning_en: tarot.card.sourceMeaningEn,
          keywords_zh: tarot.card.keywordsZh,
        },
        source: TAROT_SOURCE,
        redraw: false,
      },
      reading: reflection.content,
      quota: { used: quota.used, limit: quota.limit, degraded: quota.degraded || undefined },
    }), latencyMs: reflection.totalMs };
  }

  if (name === "two_lenses") {
    const question = (args?.question ?? "").toString().trim();
    if (!question) throw new Error("question is required");
    const method = (args?.method as "coins" | "yarrow" | "random") ?? "coins";
    const locale = normalizeDivineLocale(args?.locale);
    const deviceId = args?.device_id?.toString();
    const quotaScope = deviceId ? "mcp" : "mcp_ip";
    const quotaId = deviceId ?? clientIp;
    const quotaCheck = await precheckQuota(env, quotaScope, quotaId);
    if (!quotaCheck.ok) {
      throw new McpToolError({
        error: "daily_limit",
        retryable: false,
        used: quotaCheck.current,
        limit: quotaCheck.limit,
      });
    }
    const iChing = castHexagram(method, args?.iching_seed);
    const tarot = castTarot(args?.tarot_seed);
    const reflection = await requestTwoLensesReflection(env, {
      route: "mcp_two_lenses",
      question,
      primaryNumber: iChing.hexagram.num,
      changingNumber: iChing.changing_hexagram?.num,
      moving: iChing.moving,
      tarotNumber: tarot.card.number,
      locale,
    }, { signal });
    const quota = await commitQuota(env, quotaCheck);
    return { payload: asTextContent({
      question,
      method: "two_lenses",
      i_ching: {
        cast_method: iChing.method,
        lines: iChing.lines,
        moving: iChing.moving,
        hexagram: {
          num: iChing.hexagram.num,
          name: iChing.hexagram.name,
          unicode: iChing.hexagram.unicode,
        },
        changing_hexagram: iChing.changing_hexagram
          ? {
              num: iChing.changing_hexagram.num,
              name: iChing.changing_hexagram.name,
              unicode: iChing.changing_hexagram.unicode,
            }
          : null,
      },
      tarot: {
        method: tarot.method,
        card: {
          number: tarot.card.number,
          roman: tarot.card.roman,
          name_en: tarot.card.nameEn,
          name_zh: tarot.card.nameZh,
        },
        source: TAROT_SOURCE,
      },
      reading: reflection.content,
      quota: { used: quota.used, limit: quota.limit, degraded: quota.degraded || undefined },
    }), latencyMs: reflection.totalMs };
  }

  throw new Error(`unknown tool: ${name}`);
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version, X-Yarrow-Client",
  "Access-Control-Max-Age": "86400",
};

function withCors(r: Response): Response {
  const h = new Headers(r.headers);
  for (const [k, v] of Object.entries(CORS)) h.set(k, v);
  return new Response(r.body, { status: r.status, headers: h });
}

function withNoStore(r: Response): Response {
  const headers = new Headers(r.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(r.body, { status: r.status, headers });
}

// Best-effort support for a cancellation notification that lands on the same
// isolate. The production cancellation guarantee comes from the originating
// HTTP request's signal (enabled in wrangler.toml), not from this in-memory map.
const activeMcpToolCalls = new Map<string, AbortController>();

function mcpToolCallKey(clientIp: string, source: string, requestId: unknown): string | undefined {
  if (requestId === undefined || requestId === null) return undefined;
  return `${clientIp}:${source}:${String(requestId)}`;
}

export async function handleMcp(req: Request, env: McpEnv, ctx?: ExecutionContext): Promise<Response> {
  const source = detectClientKind(req, "mcp");

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }

  // GET = simple capability probe / discovery
  if (req.method === "GET") {
    trackUsage(env, ctx, { source, action: "mcp_probe" });
    return withCors(
      Response.json({
        name: "contivo-oracle",
        version: "1.0.0",
        protocol: PROTOCOL_VERSION,
        description: "Choose one lens — the I Ching or one upright Waite-Smith Major Arcana card — or use Two Lenses to view the same question independently through both. Named sources stay separate. Sources first. Reflection, not prediction or confirmation. The yarrow-oracle endpoint, divine tool, and oracle/divination discovery terms remain stable for compatibility.",
        tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
      }),
    );
  }

  if (req.method !== "POST") {
    return new Response("method not allowed", { status: 405, headers: CORS });
  }

  let body: JsonRpcReq;
  try {
    body = (await req.json()) as JsonRpcReq;
  } catch {
    trackUsage(env, ctx, { source, action: "mcp_rpc", status: "parse_error" });
    return withCors(rpcError(null, -32700, "Parse error"));
  }
  if (body?.jsonrpc !== "2.0" || !body.method) {
    trackUsage(env, ctx, { source, action: "mcp_rpc", status: "invalid_request" });
    return withCors(rpcError(body?.id ?? null, -32600, "Invalid Request"));
  }

  const clientIp =
    req.headers.get("CF-Connecting-IP") ?? req.headers.get("X-Forwarded-For") ?? "anonymous";

  try {
    switch (body.method) {
      case "initialize":
        trackUsage(env, ctx, { source, action: "mcp_initialize" });
        return withCors(
          rpcResult(body.id, {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: "contivo-oracle", version: "1.0.0" },
          }),
        );

      case "notifications/initialized":
        trackUsage(env, ctx, { source, action: "mcp_notification" });
        return new Response(null, { status: 202, headers: CORS });

      case "notifications/cancelled": {
        const requestKey = mcpToolCallKey(clientIp, source, body.params?.requestId);
        const controller = requestKey ? activeMcpToolCalls.get(requestKey) : undefined;
        if (controller) {
          controller.abort("mcp_notification_cancelled");
          activeMcpToolCalls.delete(requestKey!);
        }
        trackUsage(env, ctx, {
          source,
          action: "mcp_notification",
          status: controller ? "cancelled" : "not_found",
        });
        return new Response(null, { status: 202, headers: CORS });
      }

      case "ping":
        trackUsage(env, ctx, { source, action: "mcp_ping" });
        return withCors(rpcResult(body.id, {}));

      case "tools/list":
        trackUsage(env, ctx, { source, action: "mcp_tools_list" });
        return withCors(rpcResult(body.id, { tools: TOOLS }));

      case "tools/call": {
        const name = body.params?.name;
        const args = body.params?.arguments ?? {};
        if (!name) {
          trackUsage(env, ctx, { source, action: "mcp_tools_call", status: "invalid_request" });
          return withCors(rpcError(body.id, -32602, "Missing tool name"));
        }
        const requestKey = mcpToolCallKey(clientIp, source, body.id);
        const controller = new AbortController();
        const abortFromRequest = (): void => controller.abort(req.signal.reason);
        if (req.signal.aborted) abortFromRequest();
        else req.signal.addEventListener("abort", abortFromRequest, { once: true });
        if (requestKey) {
          activeMcpToolCalls.get(requestKey)?.abort("mcp_request_replaced");
          activeMcpToolCalls.set(requestKey, controller);
        }
        try {
          const outcome = await handleToolCall(env, clientIp, name, args, controller.signal);
          trackUsage(env, ctx, {
            source,
            action: `mcp_tool_${name}`,
            latencyMs: outcome.latencyMs,
            subject:
              name === "divine" || name === "tarot_reading" || name === "two_lenses"
                ? { scope: "divine", id: args?.device_id?.toString() ?? clientIp }
                : undefined,
          });
          const response = rpcResult(body.id, outcome.payload);
          return withCors(name === "divine" || name === "tarot_reading" || name === "two_lenses" ? withNoStore(response) : response);
        } catch (e: any) {
          const reflectionError = e instanceof ReflectionRequestError ? e : undefined;
          const toolError = e instanceof McpToolError ? e : undefined;
          const publicError = reflectionError
            ? reflectionPublicError(reflectionError)
            : toolError?.payload;
          const message = publicError ? JSON.stringify(publicError) : e?.message ?? String(e);
          trackUsage(env, ctx, {
            source,
            action: `mcp_tool_${name}`,
            status: publicError?.error === "daily_limit"
              ? "daily_limit"
              : publicError?.error === "request_cancelled"
                ? "cancelled"
              : reflectionError
                ? "upstream_error"
                : "error",
          });
          const response = rpcResult(body.id, {
              isError: true,
              content: [{ type: "text", text: message }],
              ...(publicError ? { structuredContent: publicError } : {}),
            });
          return withCors(name === "divine" || name === "tarot_reading" || name === "two_lenses" ? withNoStore(response) : response);
        } finally {
          req.signal.removeEventListener("abort", abortFromRequest);
          if (requestKey && activeMcpToolCalls.get(requestKey) === controller) {
            activeMcpToolCalls.delete(requestKey);
          }
        }
      }

      default:
        trackUsage(env, ctx, { source, action: "mcp_rpc", status: "method_not_found" });
        return withCors(rpcError(body.id, -32601, `Method not found: ${body.method}`));
    }
  } catch (e: any) {
    trackUsage(env, ctx, { source, action: "mcp_rpc", status: "internal_error" });
    return withCors(rpcError(body.id ?? null, -32603, "Internal error", e?.message));
  }
}
