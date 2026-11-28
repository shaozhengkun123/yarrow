/**
 * Static MCP server card served at /.well-known/mcp/server-card.json.
 *
 * Smithery and other automated MCP registry scanners use this to introspect
 * the server without going through the full JSON-RPC initialize / tools/list
 * dance. Lets us bypass any anti-bot heuristics on the /mcp endpoint.
 *
 * Schema: types from @modelcontextprotocol/sdk/types.js, per Smithery docs.
 */
export const SERVER_CARD = {
  serverInfo: {
    name: "Yarrow — Ask the I Ching. See your next step.",
    version: "0.1.0",
  },
  authentication: {
    required: false,
    schemes: [] as string[],
  },
  tools: [
    {
      name: "cast_hexagram",
      description:
        "Cast a hexagram by three coins (default), traditional yarrow stalks, or a uniform-random pick. Returns the primary hexagram, any moving lines, and the changing hexagram with bilingual classical sources.",
      inputSchema: {
        type: "object",
        properties: {
          method: {
            type: "string",
            enum: ["coins", "yarrow", "random"],
            description: "Casting method. 'coins' (default) gives the three-coin probabilities; 'yarrow' uses traditional 揲蓍 probabilities; 'random' is uniform.",
            default: "coins",
          },
          seed: {
            type: "string",
            description: "Optional stable seed for deterministic casting. If omitted, uses fresh randomness.",
          },
          locale: {
            type: "string",
            enum: ["en", "zh", "both"],
            default: "both",
          },
        },
        required: [],
      },
    },
    {
      name: "lookup_hexagram",
      description:
        "Fetch a hexagram's classical commentary by number (1–64) or by Chinese name. Includes 杨天才 modern explanation (题解 / 译文 / 评析), 朱熹《周易本义》 original Chinese, 断易天机 historical anecdote, 白话 plain-language notes, and local 易林 data.",
      inputSchema: {
        type: "object",
        properties: {
          number: { type: "integer", minimum: 1, maximum: 64 },
          name: { type: "string", description: "Chinese name, e.g. '乾', '坤', '泰'." },
          locale: { type: "string", enum: ["en", "zh", "both"], default: "both" },
        },
      },
    },
    {
      name: "lookup_yilin",
      description:
        "Fetch the 焦氏易林 verse for a primary hexagram changing into another hexagram. Local classical-source lookup; no AI call.",
      inputSchema: {
        type: "object",
        properties: {
          primary_number: { type: "integer", minimum: 1, maximum: 64 },
          changing_number: { type: "integer", minimum: 1, maximum: 64 },
        },
        required: ["primary_number", "changing_number"],
      },
    },
    {
      name: "cast_tarot",
      description:
        "Draw one upright Waite-Smith Major Arcana card for reflection. Returns the named card, one selected Arthur Edward Waite 1910/1922 source excerpt, and the exact method. No AI call and no redraw loop.",
      inputSchema: {
        type: "object",
        properties: {
          question: { type: "string", description: "Optional question context; it does not influence the draw." },
          seed: { type: "string", description: "Optional stable seed for deterministic drawing." },
        },
        required: [],
      },
    },
    {
      name: "divine",
      description:
        "Ask the I Ching. See your next step. Cast a hexagram, show the classical sources first, then offer a Wilhelm/Baynes-style reflection grounded in those sources. Sources first. Reflection, not prediction. The divine tool name remains for oracle/divination client compatibility. Supports en, zh, zh-Hant, ja, ko, es, fr, de, pt, it, ru, ar, hi, id, and bilingual. Quota: 30 readings per UTC day per anonymous caller (device_id or IP).",
      inputSchema: {
        type: "object",
        properties: {
          question: {
            type: "string",
            description: "The consultant's question, verbatim. The classical voice is direct — phrase it as the consultant would.",
          },
          locale: { type: "string", enum: ["en", "zh", "zh-Hant", "ja", "ko", "es", "fr", "de", "pt", "it", "ru", "ar", "hi", "id", "bilingual"], default: "en" },
          method: { type: "string", enum: ["coins", "yarrow", "random"], default: "coins" },
          device_id: {
            type: "string",
            description: "Optional anonymous caller ID for quota; falls back to client IP.",
          },
        },
        required: ["question"],
      },
    },
    {
      name: "tarot_reading",
      description:
        "Ask one real question through one upright Waite-Smith Major Arcana card. Returns a direct calibrated answer, exact card identity, a bound Waite 1910/1922 source excerpt, a practical reality check, and one observable next step. No reversals, astrology, redraw loop, or guaranteed prediction. Shares the 30/day completed-reading quota.",
      inputSchema: {
        type: "object",
        properties: {
          question: { type: "string", description: "The real question to reflect on." },
          locale: { type: "string", enum: ["en", "zh", "zh-Hant", "ja", "ko", "es", "fr", "de", "pt", "it", "ru", "ar", "hi", "id", "bilingual"], default: "en" },
          device_id: { type: "string", description: "Optional anonymous caller ID for quota; falls back to client IP." },
          seed: { type: "string", description: "Optional stable Tarot seed." },
        },
        required: ["question"],
      },
    },
    {
      name: "two_lenses",
      description:
        "Use one real question with two independent symbolic traditions: a source-first I-Ching cast and one upright Waite-Smith Major Arcana card. Returns a clear calibrated answer first, then source-grounded comparison and one next step without guaranteed prediction or confirmation claims. Shares the 30/day completed-reading quota.",
      inputSchema: {
        type: "object",
        properties: {
          question: { type: "string", description: "The same real question for both lenses." },
          locale: { type: "string", enum: ["en", "zh", "zh-Hant", "ja", "ko", "es", "fr", "de", "pt", "it", "ru", "ar", "hi", "id", "bilingual"], default: "en" },
          method: { type: "string", enum: ["coins", "yarrow", "random"], default: "coins" },
          device_id: { type: "string", description: "Optional anonymous caller ID for quota; falls back to client IP." },
          iching_seed: { type: "string", description: "Optional stable I-Ching seed." },
          tarot_seed: { type: "string", description: "Optional stable Tarot seed." },
        },
        required: ["question"],
      },
    },
  ],
  resources: [],
  prompts: [],
};

export function handleServerCard(_req: Request): Response {
  return new Response(JSON.stringify(SERVER_CARD, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
