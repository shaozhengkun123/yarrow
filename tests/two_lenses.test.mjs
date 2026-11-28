import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";

const buildDir = mkdtempSync(join(tmpdir(), "yarrow-worker-two-lenses-test-"));
const tarotBundle = join(buildDir, "tarot.mjs");
const twinBundle = join(buildDir, "twin.mjs");
const workerBundle = join(buildDir, "worker.mjs");

await Promise.all([
  build({ entryPoints: [new URL("../src/tarot.ts", import.meta.url).pathname], outfile: tarotBundle, bundle: true, format: "esm", platform: "node", target: "node20", logLevel: "silent" }),
  build({ entryPoints: [new URL("../src/twin_reflection.ts", import.meta.url).pathname], outfile: twinBundle, bundle: true, format: "esm", platform: "node", target: "node20", logLevel: "silent" }),
  build({ entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], outfile: workerBundle, bundle: true, format: "esm", platform: "node", target: "node20", logLevel: "silent" }),
]);

const tarot = await import(`${pathToFileURL(tarotBundle).href}?v=${Date.now()}`);
const twin = await import(`${pathToFileURL(twinBundle).href}?v=${Date.now()}`);
const worker = (await import(`${pathToFileURL(workerBundle).href}?v=${Date.now()}`)).default;
const corpus = JSON.parse(readFileSync(new URL("../src/data_hexagrams.json", import.meta.url), "utf8"));

after(() => rmSync(buildDir, { recursive: true, force: true }));

function makeKv() {
  const values = new Map();
  return {
    async get(key) { return values.get(key) ?? null; },
    async put(key, value) { values.set(key, String(value)); },
    async list() { return { keys: [], list_complete: true, cacheStatus: null }; },
  };
}

function makeEnv() {
  return {
    PROXY_URL: "https://upstream.invalid/v1/chat/completions",
    PROXY_KEY: "test-only-key",
    MODEL: "gpt-5.5",
    DAILY_LIMIT: "30",
    QUOTA: makeKv(),
  };
}

function mcpToolRequest(name, argumentsValue) {
  return new Request("https://worker.test/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Yarrow-Client": "codex_two_lenses_test" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: argumentsValue },
    }),
  });
}

function validTwinContent(request) {
  const card = tarot.tarotCardByNumber(request.tarotNumber);
  const iChingQuote = corpus[request.primaryNumber - 1].guaci.trim();
  const tarotQuote = card.sourceMeaningEn.replace(/[^A-Za-z]+/g, " ").trim().split(/\s+/).slice(0, 2).join(" ");
  return [
    "## Direct answer",
    "Answer: Favorable with conditions. Proceed only if the practical boundary named in the question is clear; otherwise pause and verify it first.",
    "## I Ching lens",
    `The current pattern asks for attention to what is already present. “${iChingQuote}” (Judgment (original)) keeps this lens source-bound.`,
    "## Tarot lens",
    `${card.nameEn} directs attention toward its selected upright terms: “${tarotQuote}” (${"Waite 1910 upright meaning"}).`,
    "## Shared themes",
    "Both lenses ask what can be observed now; their overlap is a reflection prompt, not confirmation.",
    "## Different emphasis",
    "The I Ching describes a changing situation, while the card isolates one symbolic pressure.",
    "## Next step",
    "For the next day, write down one assumption and one observable sign that could challenge it.",
  ].join("\n\n");
}

test("Major Arcana corpus is complete, source-bound, and deterministic", () => {
  const cards = tarot.allMajorArcana();
  assert.equal(cards.length, 22);
  assert.deepEqual(cards.map((card) => card.number), Array.from({ length: 22 }, (_, index) => index));
  assert.equal(new Set(cards.map((card) => card.nameEn)).size, 22);
  assert.match(tarot.TAROT_SOURCE.url, /^https:\/\/en\.wikisource\.org\//);
  for (const card of cards) {
    assert.ok(card.nameEn && card.nameZh && card.sourceMeaningEn && card.keywordsZh);
  }
  assert.equal(tarot.castTarot("same-seed").card.number, tarot.castTarot("same-seed").card.number);
  assert.ok(new Set(Array.from({ length: 200 }, (_, index) => tarot.castTarot(`seed-${index}`).card.number)).size >= 20);
});

test("two-lenses prompt binds one canonical hexagram structure and one exact Tarot card", () => {
  for (const locale of ["en", "zh", "bilingual"]) {
    const prompt = twin.buildTwoLensesPrompt({
      question: "What deserves my attention?",
      primaryNumber: 19,
      changingNumber: 11,
      moving: [1],
      tarotNumber: 14,
      locale,
    });
    assert.ok(prompt.includes(corpus[18].guaci.trim()));
    assert.ok(prompt.includes(corpus[10].guaci.trim()));
    assert.ok(prompt.includes("XIV. Temperance / 节制"));
    assert.ok(prompt.includes(tarot.tarotCardByNumber(14).sourceMeaningEn));
    assert.ok(prompt.includes(corpus[18].yilin[`之${corpus[10].name}`].verse.trim()));
    const yiLinNote = corpus[18].yilin[`之${corpus[10].name}`].an || corpus[18].yilin[`之${corpus[10].name}`].note;
    assert.ok(yiLinNote);
    assert.equal(prompt.includes(yiLinNote.trim()), false);
    assert.match(prompt, /Reference translation excerpt/);
    assert.match(prompt, /Preferred exact citation/);
    assert.ok(prompt.includes("Agreement between the lenses") === false);
    assert.match(prompt, /Never invent agreement or treat it as proof/);
    assert.match(prompt, /report only supported overlap; if none, say so/);
    assert.match(prompt, /report only supported difference; if none, say so/);
    assert.match(prompt, /Preserve conflict; never force consensus or contrast/);
    const ceiling = locale === "bilingual" ? 2750 : 2600;
    assert.ok(prompt.length <= ceiling, `${locale} prompt is ${prompt.length} chars`);
  }
  assert.throws(() => twin.buildTwoLensesPrompt({
    question: "bad structure",
    primaryNumber: 19,
    changingNumber: 5,
    moving: [1],
    tarotNumber: 14,
    locale: "en",
  }), /changing hexagram/);
});

test("two-lenses restores the witnessed 33-to-44 verse and fails closed on damaged Yi Lin text", () => {
  const corrected = twin.buildTwoLensesPrompt({
    question: "Should I take one more day away?",
    primaryNumber: 33,
    changingNumber: 44,
    moving: [2],
    tarotNumber: 13,
    locale: "zh",
  });
  assert.ok(corrected.includes("陈妫敬仲，兆兴齐姜。乃适营丘，八世大昌。"));
  assert.equal(corrected.includes("陈[]敬仲"), false);

  const damaged = twin.buildTwoLensesPrompt({
    question: "What should I review?",
    primaryNumber: 1,
    changingNumber: 4,
    moving: [1, 3, 5, 6],
    tarotNumber: 1,
    locale: "en",
  });
  assert.ok(damaged.includes("the Yi Lin verse is unavailable for this canonical pair."));
  assert.equal(damaged.includes(corpus[0].yilin["之蒙"].verse.trim()), false);
});

test("two-lenses validation requires a direct answer, six sections, and both exact source bindings", () => {
  const request = {
    question: "What deserves my attention?",
    primaryNumber: 19,
    changingNumber: 11,
    moving: [1],
    tarotNumber: 14,
    locale: "en",
  };
  const content = validTwinContent(request);
  assert.deepEqual(twin.validateTwoLensesContent(content, request), {
    ok: true,
    sectionCount: 6,
    hasDirectAnswer: true,
    hasIChingSourceQuote: true,
    hasTarotSourceQuote: true,
    namesTarotCard: true,
    avoidsConfirmationClaim: true,
  });
  assert.equal(twin.validateTwoLensesContent(content.replace("Answer:", "Context:"), request).hasDirectAnswer, false);
  assert.equal(twin.validateTwoLensesContent(content.replace("## Different emphasis", "Different emphasis"), request).ok, false);
  assert.equal(twin.validateTwoLensesContent(content.replace("Economy", "Prediction"), request).hasTarotSourceQuote, false);
  assert.equal(twin.validateTwoLensesContent(content.replace("their overlap is a reflection prompt, not confirmation", "both readings confirm the future"), request).avoidsConfirmationClaim, false);
});

test("two-lenses repairs a source-only miss locally instead of paying for a second generation", async () => {
  const request = {
    route: "mcp_two_lenses",
    question: "What deserves my attention?",
    primaryNumber: 19,
    changingNumber: 11,
    moving: [1],
    tarotNumber: 14,
    locale: "en",
  };
  const exactQuote = corpus[request.primaryNumber - 1].guaci.trim();
  const sourceMiss = validTwinContent(request).replace(
    `“${exactQuote}” (Judgment (original))`,
    "the supplied Judgment points to the current pattern",
  );
  let calls = 0;
  const result = await twin.requestTwoLensesReflection(makeEnv(), request, {
    fetchImpl: async () => {
      calls += 1;
      return Response.json({ choices: [{ message: { content: sourceMiss } }] });
    },
  });
  assert.equal(calls, 1);
  assert.match(result.content, /Source check:/);
  assert.equal(twin.validateTwoLensesContent(result.content, request).ok, true);
});

test("cast_tarot MCP tool returns no-AI method and named public source", async () => {
  const response = await worker.fetch(mcpToolRequest("cast_tarot", { question: "Q", seed: "tarot-contract" }), makeEnv());
  assert.equal(response.status, 200);
  const envelope = await response.json();
  const payload = JSON.parse(envelope.result.content[0].text);
  assert.equal(payload.question, "Q");
  assert.equal(payload.method, "major_arcana_one_card_upright");
  assert.equal(payload.redraw, false);
  assert.match(payload.source.url, /^https:\/\/en\.wikisource\.org\//);
  assert.ok(Number.isInteger(payload.card.number));
  assert.ok(payload.card.source_meaning_en);
});

test("two_lenses MCP tool preserves both seeded identities and consumes one completed-reading quota", async () => {
  const env = makeEnv();
  const ichingSeed = "i-contract";
  const tarotSeed = "t-contract";
  const castResponse = await worker.fetch(mcpToolRequest("cast_hexagram", { question: "Q", method: "coins", seed: ichingSeed }), env);
  const castEnvelope = await castResponse.json();
  const castPayload = JSON.parse(castEnvelope.result.content[0].text);
  const tarotResponse = await worker.fetch(mcpToolRequest("cast_tarot", { question: "Q", seed: tarotSeed }), env);
  const tarotEnvelope = await tarotResponse.json();
  const tarotPayload = JSON.parse(tarotEnvelope.result.content[0].text);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.reasoning_effort, "low");
    assert.equal(body.max_tokens, 1100);
    assert.equal(body.temperature, undefined);
    const prompt = body.messages[1].content;
    assert.ok(prompt.includes(castPayload.hexagram.guaci));
    assert.ok(prompt.includes(tarotPayload.card.name_en));
    return Response.json({ choices: [{ message: { content: validTwinContent({
      question: "Q",
      primaryNumber: castPayload.hexagram.num,
      changingNumber: castPayload.changing_hexagram?.num,
      moving: castPayload.moving,
      tarotNumber: tarotPayload.card.number,
      locale: "en",
    }) } }] });
  };
  try {
    const response = await worker.fetch(mcpToolRequest("two_lenses", {
      question: "Q",
      method: "coins",
      locale: "en",
      device_id: "two-lenses-device",
      iching_seed: ichingSeed,
      tarot_seed: tarotSeed,
    }), env);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
    const envelope = await response.json();
    const payload = JSON.parse(envelope.result.content[0].text);
    assert.equal(payload.i_ching.hexagram.num, castPayload.hexagram.num);
    assert.equal(payload.tarot.card.number, tarotPayload.card.number);
    assert.equal(payload.quota.used, 1);
    assert.equal(payload.method, "two_lenses");
    assert.match(payload.reading, /## Direct answer/);
    assert.match(payload.reading, /Answer:/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
