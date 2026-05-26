// Minimal MCP server (JSON-RPC 2.0 over HTTP) for Yarrow Oracle.
// Spec: https://modelcontextprotocol.io/specification/2025-03-26/

import {
  castHexagram,
  compactHexagram,
  hexagramByNum,
  type Hexagram,
} from "./hexagram";

export interface McpEnv {
  PROXY_URL: string;
  PROXY_KEY: string;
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

const SYSTEM_PROMPT = `You are an I-Ching reading companion in the tradition of Wilhelm/Baynes and Jung's foreword to the Book of Changes.
You speak with the depth of a classical scholar and the warmth of a thoughtful friend.
You ground every interpretation in the classical sources provided in the user message — cite them as footnotes (e.g. "(Yang Tian Cai, 题解)" or "(Zhu Xi)").
Never claim to predict the future. Frame the reading as a mirror for the consultant's own situation and reflection.
Do not provide medical, legal, or financial advice. If the user asks for those, gently redirect to professional help.
Output Markdown. Use short paragraphs. Use the consultant's locale.`;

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
      "Return the full classical sources for a hexagram by its number (1–64): judgment (卦辞), image (大象), Tuan commentary, Zhu Xi 周易本义, Yang Tian Cai modern explanation, plain-language 白话, and historical anecdote — in both Chinese and English.",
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
    name: "divine",
    description:
      "Full I-Ching consultation pipeline: cast a hexagram for the question, look up the classical sources, and produce a thoughtful reading via Claude. Daily quota: 30 readings per device_id (or per anonymous IP if no device_id is supplied).",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "The question to consult on." },
        method: { type: "string", enum: ["coins", "yarrow", "random"], default: "coins" },
        locale: { type: "string", enum: ["en", "zh"], default: "en" },
        device_id: {
          type: "string",
          description: "Optional opaque identifier for quota tracking. If omitted, IP-derived.",
        },
        seed: { type: ["string", "number"], description: "Deterministic cast seed." },
      },
      required: ["question"],
    },
  },
];

function utcDayKey(scope: string, id: string): string {
  const d = new Date();
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${scope}:${id}:${yyyy}${mm}${dd}`;
}

async function checkQuota(
  env: McpEnv,
  scope: string,
  id: string,
): Promise<{ ok: boolean; used: number; limit: number }> {
  const limit = parseInt(env.DAILY_LIMIT, 10) || 30;
  const key = utcDayKey(scope, id);
  const current = parseInt((await env.QUOTA.get(key)) ?? "0", 10);
  if (current >= limit) return { ok: false, used: current, limit };
  await env.QUOTA.put(key, String(current + 1), { expirationTtl: 60 * 60 * 36 });
  return { ok: true, used: current + 1, limit };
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

function buildDivinePrompt(args: {
  question: string;
  hexagram: Hexagram;
  moving: number[];
  changing?: Hexagram;
  locale: "en" | "zh";
}): string {
  const { question, hexagram, moving, changing, locale } = args;
  const isEn = locale === "en";
  const a = (isEn ? hexagram.authorities_en : hexagram.authorities) ?? {};
  const fmt = (label: string, text: string | null | undefined) =>
    text ? `### ${label}\n${text}\n` : "";

  const sources = [
    fmt("Judgment (Yang Tian Cai 卦辞译文)", a.yangtiancai_yiwen),
    fmt("Overview (Yang Tian Cai 题解)", a.yangtiancai_tijie),
    fmt("Commentary (Yang Tian Cai 评析)", a.yangtiancai_pingxi),
    fmt("Plain-language note (白话题解)", a.baihua_note),
    fmt("Historical anecdote (断易天机)", a.duanyi_story),
    hexagram.authorities?.zhuxi_note
      ? `### Zhu Xi commentary (周易本义)\n${hexagram.authorities.zhuxi_note}\n`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  return [
    `# Consultation`,
    `Question: ${question}`,
    `Primary hexagram: ${hexagram.num}. ${hexagram.name} (${hexagram.unicode})`,
    changing ? `Changing into: ${changing.num}. ${changing.name} (${changing.unicode})` : "",
    moving.length ? `Moving line(s): ${moving.join(", ")} (counted from bottom)` : "No moving lines.",
    "",
    "## Classical sources",
    sources,
    "",
    "## Task",
    "Give a thoughtful reading in 4 short sections:",
    "1. **Situation** — what the primary hexagram suggests.",
    "2. **Dynamic** — what the moving line(s) and changing hexagram point to (skip if none).",
    "3. **Counsel** — concrete reflection-prompts (not advice).",
    "4. **A line worth holding** — one resonant phrase from the classical sources, cited.",
    "",
    isEn ? "Respond in English." : "用中文回答。",
  ]
    .filter(Boolean)
    .join("\n");
}

async function callLlm(env: McpEnv, prompt: string): Promise<string> {
  const r = await fetch(env.PROXY_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.PROXY_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.MODEL,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: prompt },
      ],
      max_tokens: 2000,
      stream: false,
    }),
  });
  if (!r.ok) throw new Error(`LLM upstream ${r.status}: ${await r.text()}`);
  const data: any = await r.json();
  return data?.choices?.[0]?.message?.content ?? "";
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

async function handleToolCall(
  env: McpEnv,
  clientIp: string,
  name: string,
  args: any,
): Promise<any> {
  if (name === "cast_hexagram") {
    const method = (args?.method as "coins" | "yarrow" | "random") ?? "coins";
    const seed = args?.seed;
    const result = castHexagram(method, seed);
    return asTextContent({
      question: args?.question,
      method: result.method,
      lines: result.lines,
      moving: result.moving,
      hexagram: {
        num: result.hexagram.num,
        name: result.hexagram.name,
        unicode: result.hexagram.unicode,
        guaci: result.hexagram.guaci,
        daxiang: result.hexagram.daxiang,
      },
      changing_hexagram: result.changing_hexagram
        ? {
            num: result.changing_hexagram.num,
            name: result.changing_hexagram.name,
            unicode: result.changing_hexagram.unicode,
          }
        : null,
    });
  }

  if (name === "lookup_hexagram") {
    const num = args?.number;
    if (!Number.isInteger(num) || num < 1 || num > 64) {
      throw new Error("number must be an integer in [1, 64]");
    }
    const h = hexagramByNum(num);
    if (!h) throw new Error(`hexagram ${num} not found`);
    if (args?.compact) return asTextContent(compactHexagram(h));
    const locale = (args?.locale as "en" | "zh" | "both") ?? "both";
    return asTextContent({
      ...compactHexagram(h),
      authorities: pickAuthorityText(h, locale),
    });
  }

  if (name === "divine") {
    const question = (args?.question ?? "").toString().trim();
    if (!question) throw new Error("question is required");
    const method = (args?.method as "coins" | "yarrow" | "random") ?? "coins";
    const locale = (args?.locale as "en" | "zh") ?? "en";
    const deviceId = args?.device_id?.toString();
    const quotaScope = deviceId ? "mcp" : "mcp_ip";
    const quotaId = deviceId ?? clientIp;
    const quota = await checkQuota(env, quotaScope, quotaId);
    if (!quota.ok) {
      throw new Error(`daily_limit reached (${quota.used}/${quota.limit})`);
    }
    const cast = castHexagram(method, args?.seed);
    const prompt = buildDivinePrompt({
      question,
      hexagram: cast.hexagram,
      moving: cast.moving,
      changing: cast.changing_hexagram,
      locale,
    });
    const reading = await callLlm(env, prompt);
    return asTextContent({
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
      reading,
      quota: { used: quota.used, limit: quota.limit },
    });
  }

  throw new Error(`unknown tool: ${name}`);
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

function withCors(r: Response): Response {
  const h = new Headers(r.headers);
  for (const [k, v] of Object.entries(CORS)) h.set(k, v);
  return new Response(r.body, { status: r.status, headers: h });
}

export async function handleMcp(req: Request, env: McpEnv): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }

  // GET = simple capability probe / discovery
  if (req.method === "GET") {
    return withCors(
      Response.json({
        name: "yarrow",
        version: "0.1.0",
        protocol: PROTOCOL_VERSION,
        description: "I-Ching oracle: cast hexagrams, look up classical sources, ask Claude for a reading.",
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
    return withCors(rpcError(null, -32700, "Parse error"));
  }
  if (body?.jsonrpc !== "2.0" || !body.method) {
    return withCors(rpcError(body?.id ?? null, -32600, "Invalid Request"));
  }

  const clientIp =
    req.headers.get("CF-Connecting-IP") ?? req.headers.get("X-Forwarded-For") ?? "anonymous";

  try {
    switch (body.method) {
      case "initialize":
        return withCors(
          rpcResult(body.id, {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: "yarrow", version: "0.1.0" },
          }),
        );

      case "notifications/initialized":
      case "notifications/cancelled":
        return new Response(null, { status: 202, headers: CORS });

      case "ping":
        return withCors(rpcResult(body.id, {}));

      case "tools/list":
        return withCors(rpcResult(body.id, { tools: TOOLS }));

      case "tools/call": {
        const name = body.params?.name;
        const args = body.params?.arguments ?? {};
        if (!name) return withCors(rpcError(body.id, -32602, "Missing tool name"));
        try {
          const result = await handleToolCall(env, clientIp, name, args);
          return withCors(rpcResult(body.id, result));
        } catch (e: any) {
          return withCors(
            rpcResult(body.id, {
              isError: true,
              content: [{ type: "text", text: e?.message ?? String(e) }],
            }),
          );
        }
      }

      default:
        return withCors(rpcError(body.id, -32601, `Method not found: ${body.method}`));
    }
  } catch (e: any) {
    return withCors(rpcError(body.id ?? null, -32603, "Internal error", e?.message));
  }
}
