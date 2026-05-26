/**
 * Yarrow Oracle — thin proxy in front of the user's OpenAI-compatible LLM gateway.
 *
 * Endpoints:
 *   GET  /                  landing page (HTML)
 *   POST /api/divine        non-streaming JSON reply (used by iOS app)
 *   POST /api/divine/stream streaming SSE pass-through (used by iOS app)
 *   POST /mcp               MCP JSON-RPC 2.0 endpoint
 *   GET  /mcp               MCP capability probe
 */

import { handleMcp } from "./mcp";
import { LANDING_PAGE_HTML } from "./landing";
import { handleServerCard } from "./server_card";

export interface Env {
  PROXY_URL: string;
  PROXY_KEY: string;
  MODEL: string;
  DAILY_LIMIT: string;
  QUOTA: KVNamespace;
}

interface DivineBody {
  device_id?: string;
  question?: string;
  hexagram?: any;
  moving_yao?: number;
  bian_num?: number;
  locale?: "en" | "zh";
}

const SYSTEM_PROMPT = `You are an I-Ching reading companion in the tradition of Wilhelm/Baynes and Jung's foreword to the Book of Changes.
You speak with the depth of a classical scholar and the warmth of a thoughtful friend.
You ground every interpretation in the classical sources provided in the user message — cite them as footnotes (e.g. "(Yang Tian Cai, 题解)" or "(Zhu Xi)").
Never claim to predict the future. Frame the reading as a mirror for the consultant's own situation and reflection.
Do not provide medical, legal, or financial advice. If the user asks for those, gently redirect to professional help.
Output Markdown. Use short paragraphs. Use the consultant's locale.`;

function utcDayKey(deviceId: string): string {
  const d = new Date();
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${deviceId}:${yyyy}${mm}${dd}`;
}

async function checkAndBumpQuota(env: Env, deviceId: string): Promise<{ ok: boolean; used: number; limit: number }> {
  const limit = parseInt(env.DAILY_LIMIT, 10) || 30;
  const key = utcDayKey(deviceId);
  const current = parseInt((await env.QUOTA.get(key)) ?? "0", 10);
  if (current >= limit) return { ok: false, used: current, limit };
  await env.QUOTA.put(key, String(current + 1), { expirationTtl: 60 * 60 * 36 });
  return { ok: true, used: current + 1, limit };
}

function buildUserPrompt(body: DivineBody): string {
  const hx = body.hexagram ?? {};
  const a = hx.authorities ?? {};
  const ae = hx.authorities_en ?? {};
  const locale = body.locale ?? "en";
  const isEn = locale === "en";

  const fmt = (label: string, zh?: string, en?: string) => {
    const text = isEn && en ? en : zh;
    return text ? `### ${label}\n${text}\n` : "";
  };

  const sources = [
    fmt("Judgment (Yang Tian Cai 卦辞译文)", a.yangtiancai_yiwen, ae.yangtiancai_yiwen),
    fmt("Overview (Yang Tian Cai 题解)",      a.yangtiancai_tijie, ae.yangtiancai_tijie),
    fmt("Commentary (Yang Tian Cai 评析)",    a.yangtiancai_pingxi, ae.yangtiancai_pingxi),
    fmt("Plain-language note (白话题解)",      a.baihua_note,        ae.baihua_note),
    fmt("Historical anecdote (断易天机)",     a.duanyi_story,       ae.duanyi_story),
    a.zhuxi_note ? `### Zhu Xi commentary (周易本义, original Chinese)\n${a.zhuxi_note}\n` : "",
  ].filter(Boolean).join("\n");

  const guidance = isEn
    ? "Respond in English."
    : "Respond in Chinese.";

  return [
    `# Consultation`,
    `Question: ${body.question ?? "(no explicit question)"}`,
    `Primary hexagram: ${hx.num}. ${hx.name} (${hx.unicode})`,
    body.bian_num && body.bian_num !== hx.num ? `Changing into: hexagram #${body.bian_num}` : "",
    body.moving_yao ? `Moving line: ${body.moving_yao} (counted from bottom)` : "",
    "",
    "## Classical sources",
    sources,
    "",
    "## Task",
    "Give a thoughtful reading in 4 short sections:",
    "1. **Situation** — what the primary hexagram suggests about the consultant's current state.",
    "2. **Dynamic** — what the moving line and the changing hexagram point to.",
    "3. **Counsel** — concrete reflection-prompts (not advice).",
    "4. **A line worth holding** — one resonant phrase from the classical sources, cited.",
    "",
    guidance,
  ].filter(Boolean).join("\n");
}

async function callProxy(env: Env, prompt: string, stream: boolean): Promise<Response> {
  return fetch(env.PROXY_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.PROXY_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.MODEL,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user",   content: prompt },
      ],
      max_tokens: 2000,
      stream,
    }),
  });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/mcp") return handleMcp(req, env);
    if (url.pathname === "/.well-known/mcp/server-card.json") return handleServerCard(req);

    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      return new Response(LANDING_PAGE_HTML, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

    const isStream = url.pathname.endsWith("/stream");
    if (!url.pathname.startsWith("/api/divine")) return new Response("not found", { status: 404 });

    let body: DivineBody;
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: "invalid json" }, { status: 400 });
    }

    if (!body.device_id || !body.hexagram) {
      return Response.json({ error: "device_id and hexagram are required" }, { status: 400 });
    }

    const quota = await checkAndBumpQuota(env, body.device_id);
    if (!quota.ok) {
      return Response.json(
        { error: "daily_limit", used: quota.used, limit: quota.limit },
        { status: 429 },
      );
    }

    const prompt = buildUserPrompt(body);
    const upstream = await callProxy(env, prompt, isStream);

    if (!upstream.ok) {
      const text = await upstream.text();
      return new Response(text, { status: upstream.status });
    }

    if (isStream) {
      return new Response(upstream.body, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          "X-Quota-Used": String(quota.used),
          "X-Quota-Limit": String(quota.limit),
        },
      });
    }

    const data: any = await upstream.json();
    const content = data?.choices?.[0]?.message?.content ?? "";
    return Response.json(
      { content, quota: { used: quota.used, limit: quota.limit } },
      { headers: { "X-Quota-Used": String(quota.used), "X-Quota-Limit": String(quota.limit) } },
    );
  },
};
