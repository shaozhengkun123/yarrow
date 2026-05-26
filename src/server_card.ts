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
    name: "Yarrow — I-Ching Oracle",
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
        "Fetch a hexagram's classical commentary by number (1–64) or by Chinese name. Includes 杨天才 modern explanation (题解 / 译文 / 评析), 朱熹《周易本义》 original Chinese, 断易天机 historical anecdote, and 白话 plain-language notes.",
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
      name: "divine",
      description:
        "One-shot reading: cast a hexagram for the question, look up the classical sources, and generate a Wilhelm/Baynes-style reflection grounded in those sources. Bilingual (en/zh). Quota: 30 readings per UTC day per anonymous caller (device_id or IP). For reflection, not prediction.",
      inputSchema: {
        type: "object",
        properties: {
          question: {
            type: "string",
            description: "The consultant's question, verbatim. The classical voice is direct — phrase it as the consultant would.",
          },
          locale: { type: "string", enum: ["en", "zh"], default: "en" },
          method: { type: "string", enum: ["coins", "yarrow", "random"], default: "coins" },
          device_id: {
            type: "string",
            description: "Optional anonymous caller ID for quota; falls back to client IP.",
          },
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
