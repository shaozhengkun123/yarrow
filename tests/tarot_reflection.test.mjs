import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";

const buildDir = mkdtempSync(join(tmpdir(), "yarrow-worker-tarot-reading-test-"));
const tarotBundle = join(buildDir, "tarot.mjs");
const reflectionBundle = join(buildDir, "tarot-reflection.mjs");
const workerBundle = join(buildDir, "worker.mjs");

await Promise.all([
  build({ entryPoints: [new URL("../src/tarot.ts", import.meta.url).pathname], outfile: tarotBundle, bundle: true, format: "esm", platform: "node", target: "node20", logLevel: "silent" }),
  build({ entryPoints: [new URL("../src/tarot_reflection.ts", import.meta.url).pathname], outfile: reflectionBundle, bundle: true, format: "esm", platform: "node", target: "node20", logLevel: "silent" }),
  build({ entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], outfile: workerBundle, bundle: true, format: "esm", platform: "node", target: "node20", logLevel: "silent" }),
]);

const tarot = await import(`${pathToFileURL(tarotBundle).href}?v=${Date.now()}`);
const reflection = await import(`${pathToFileURL(reflectionBundle).href}?v=${Date.now()}`);
const worker = (await import(`${pathToFileURL(workerBundle).href}?v=${Date.now()}`)).default;

after(() => rmSync(buildDir, { recursive: true, force: true }));

function makeKv() {
  const values = new Map();
  return {
    puts: [],
    async get(key) { return values.get(key) ?? null; },
    async put(key, value) { this.puts.push({ key, value }); values.set(key, String(value)); },
    async list() { return { keys: [], list_complete: true, cacheStatus: null }; },
  };
}

function makeEnv(kv = makeKv()) {
  return { PROXY_URL: "https://upstream.invalid/v1/chat/completions", PROXY_KEY: "test-only-key", MODEL: "gpt-5.5", DAILY_LIMIT: "30", QUOTA: kv };
}

function validContent(card, locale = "en") {
  const quote = card.sourceMeaningEn.replace(/[^A-Za-z]+/g, " ").trim().split(/\s+/).slice(0, 3).join(" ");
  if (locale === "zh") return [
    "## 结论先说",
    "结论：可以考虑，但先把明天必须完成的工作交代清楚，再决定是否继续请假。",
    "## 牌面依据",
    `${card.nameZh}（${card.nameEn}）把重点放在“${quote}”（Waite 1910 upright meaning），提醒你判断自己的真实余量。`,
    "## 现实提醒",
    "牌面不是批准或拒绝；关键是休息是否能解决当前消耗，以及缺席成本是否已安排。",
    "## 下一步",
    "今晚列出明天必须处理的一件事和请假后可验证的恢复目标，再作决定。",
  ].join("\n\n");
  return [
    "## Direct answer",
    "Answer: Consider it only if tomorrow's essential handoff is covered and the extra rest has a concrete purpose.",
    "## Card and source",
    `${card.nameEn} names the pressure through “${quote}” (Waite 1910 upright meaning), keeping the reading tied to the fixed upright source.`,
    "## Reality check",
    "The card is not permission or proof; compare the cost of absence with what one more day would actually restore.",
    "## Next step",
    "Tonight, write one must-cover obligation and one observable recovery goal, then decide once.",
  ].join("\n\n");
}

function mcpToolRequest(name, args) {
  return new Request("https://worker.test/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Yarrow-Client": "codex_tarot_reading_test" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
}

test("Tarot-only prompt binds one card and forbids blended systems", () => {
  const card = tarot.tarotCardByNumber(14);
  const prompt = reflection.buildTarotReflectionPrompt({ question: "Should I take another day off?", tarotNumber: 14, locale: "en" });
  assert.match(prompt, /XIV\. Temperance \/ 节制/);
  assert.ok(prompt.includes(card.sourceMeaningEn));
  assert.match(prompt, /exactly four short sections/);
  assert.match(prompt, /Do not introduce another card, reversal, astrology, numerology/);
  assert.ok(prompt.length < 2600, `prompt is ${prompt.length} chars`);
});

test("Tarot-only validation requires direct answer, exact card, four sections, and bound Waite quote", () => {
  const card = tarot.tarotCardByNumber(14);
  const request = { question: "Should I take another day off?", tarotNumber: 14, locale: "en" };
  const content = validContent(card);
  assert.deepEqual(reflection.validateTarotReflectionContent(content, request), {
    ok: true,
    sectionCount: 4,
    hasDirectAnswer: true,
    namesCard: true,
    hasWaiteSourceQuote: true,
    avoidsUnsupportedClaims: true,
  });
  assert.equal(reflection.validateTarotReflectionContent(content.replace("Answer:", "Context:"), request).hasDirectAnswer, false);
  assert.equal(reflection.validateTarotReflectionContent(content.replace(card.nameEn, "Another card"), request).namesCard, false);
  assert.equal(reflection.validateTarotReflectionContent(content.replace("Waite 1910 upright meaning", "modern meaning"), request).hasWaiteSourceQuote, false);
  assert.equal(reflection.validateTarotReflectionContent(content.replace("## Reality check", "Reality check"), request).sectionCount, 3);
  assert.equal(reflection.validateTarotReflectionContent(`${content}\n\nThis will definitely happen.`, request).avoidsUnsupportedClaims, false);
});

test("Tarot-only request repairs a source-only miss locally and keeps the low token budget", async () => {
  const card = tarot.tarotCardByNumber(14);
  const request = { route: "mcp_tarot", question: "Should I take another day off?", tarotNumber: 14, locale: "zh" };
  const sourceMiss = validContent(card, "zh").replace(/“[^”]+”（Waite 1910 upright meaning）/, "固定牌义提醒你判断自己的真实余量");
  let calls = 0;
  const result = await reflection.requestTarotReflection(makeEnv(), request, {
    fetchImpl: async (_url, init) => {
      calls += 1;
      const body = JSON.parse(init.body);
      assert.equal(body.max_tokens, 700);
      assert.equal(body.reasoning_effort, "low");
      return Response.json({ choices: [{ message: { content: sourceMiss } }] });
    },
  });
  assert.equal(calls, 1);
  assert.equal(reflection.validateTarotReflectionContent(result.content, request).ok, true);
});

test("tarot_reading MCP returns the fixed card, direct answer, no-store, and commits one completed quota", async () => {
  const env = makeEnv();
  const seed = "tarot-reading-contract";
  const card = tarot.castTarot(seed).card;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.ok(body.messages[1].content.includes(card.sourceMeaningEn));
    return Response.json({ choices: [{ message: { content: validContent(card, "zh") } }] });
  };
  try {
    const response = await worker.fetch(mcpToolRequest("tarot_reading", { question: "明天继续请假合适吗？", locale: "zh", device_id: "tarot-device", seed }), env);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
    const envelope = await response.json();
    const payload = JSON.parse(envelope.result.content[0].text);
    assert.equal(payload.method, "tarot_one_lens");
    assert.equal(payload.tarot.card.number, card.number);
    assert.equal(payload.tarot.redraw, false);
    assert.match(payload.reading, /结论：/);
    assert.equal(payload.quota.used, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
