import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";

const repoRoot = new URL("..", import.meta.url);
const buildDir = mkdtempSync(join(tmpdir(), "yarrow-worker-reflection-test-"));
const reflectionBundle = join(buildDir, "reflection.mjs");
const workerBundle = join(buildDir, "worker.mjs");

await Promise.all([
  build({
    entryPoints: [new URL("../src/reflection.ts", import.meta.url).pathname],
    outfile: reflectionBundle,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node20",
    logLevel: "silent",
  }),
  build({
    entryPoints: [new URL("../src/index.ts", import.meta.url).pathname],
    outfile: workerBundle,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node20",
    logLevel: "silent",
  }),
]);

const reflection = await import(`${pathToFileURL(reflectionBundle).href}?v=${Date.now()}`);
const worker = (await import(`${pathToFileURL(workerBundle).href}?v=${Date.now()}`)).default;
const corpus = JSON.parse(readFileSync(new URL("../src/data_hexagrams.json", import.meta.url), "utf8"));
const wranglerConfig = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");

after(() => rmSync(buildDir, { recursive: true, force: true }));

function makeKv() {
  const values = new Map();
  const puts = [];
  return {
    puts,
    async get(key) {
      return values.get(key) ?? null;
    },
    async put(key, value) {
      values.set(key, String(value));
      puts.push({ key, value: String(value) });
    },
    async list() {
      return { keys: [], list_complete: true, cacheStatus: null };
    },
  };
}

function makeEnv(kv = makeKv()) {
  return {
    PROXY_URL: "https://upstream.invalid/v1/chat/completions",
    PROXY_KEY: "test-only-key",
    MODEL: "gpt-5.5",
    DAILY_LIMIT: "30",
    QUOTA: kv,
  };
}

function makeCtx() {
  const pending = [];
  return {
    waitUntil(promise) {
      pending.push(Promise.resolve(promise));
    },
    async drain() {
      while (pending.length) await Promise.all(pending.splice(0));
    },
  };
}

async function captureConsole(run) {
  const original = console.log;
  const logs = [];
  console.log = (...args) => logs.push(args.map(String).join(" "));
  try {
    return { value: await run(), logs };
  } finally {
    console.log = original;
  }
}

function restRequest(overrides = {}, path = "/api/divine") {
  return new Request(`https://worker.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Yarrow-Client": "ios_reflection_test" },
    body: JSON.stringify({
      device_id: "test-device-private-marker",
      question: "QUESTION_PRIVATE_MARKER",
      hexagram: {
        num: 19,
        authorities: { yangtiancai_yiwen: "MALICIOUS_CLIENT_AUTHORITY" },
        authorities_en: { yangtiancai_yiwen: "MALICIOUS_CLIENT_AUTHORITY_EN" },
      },
      moving_yao: 1,
      bian_num: 11,
      locale: "en",
      ...overrides,
    }),
  });
}

function mcpToolRequest(name, argumentsValue) {
  return new Request("https://worker.test/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Yarrow-Client": "mcp_reflection_test" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: argumentsValue },
    }),
  });
}

function mcpRequest(argumentsValue) {
  return mcpToolRequest("divine", argumentsValue);
}

function mcpCancellationRequest(requestId = 1) {
  return new Request("https://worker.test/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Yarrow-Client": "mcp_reflection_test" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      method: "notifications/cancelled",
      params: { requestId, reason: "test cancellation" },
    }),
  });
}

function completeReflection(quote, marker = "") {
  return [
    "## What this is pointing at",
    `The situation calls for a calm look at what is already present. ${marker}`.trim(),
    "## What is changing",
    "The contrast shows movement without turning it into a prediction.",
    "## One thing to try",
    "Name one small step that remains within your control.",
    "## A line worth holding",
    `“${quote}” (Judgment (original)) is worth holding because it keeps the reflection grounded.`,
  ].join("\n\n");
}

function compactHanForTest(value) {
  return (String(value).normalize("NFKC").match(/\p{Script=Han}/gu) ?? []).join("");
}

function sourceQuoteFromRequest(init) {
  const payload = JSON.parse(init.body);
  const prompt = payload.messages[1].content;
  const match = prompt.match(/#### Judgment \(original\)\n([^\n]+)/);
  assert.ok(match && match[1].trim(), "canonical Judgment must be present in the upstream prompt");
  return match[1].trim();
}

function successfulUpstream(content = completeReflection(corpus[18].guaci.trim())) {
  return Response.json({ choices: [{ message: { content } }] });
}

function successfulUpstreamForRequest(init, marker = "") {
  return successfulUpstream(completeReflection(sourceQuoteFromRequest(init), marker));
}

test("production enables incoming Request.signal cancellation propagation", () => {
  assert.match(wranglerConfig, /compatibility_flags\s*=\s*\[[^\]]*"enable_request_signal"[^\]]*\]/);
});

test("canonical source packet covers all 64x64 pairs without secondary prompt sections", () => {
  const forbiddenHeadings = [
    "### Overview (Yang Tian Cai 题解)",
    "### Commentary (Yang Tian Cai 评析)",
    "### Plain-language note (白话题解)",
    "### Historical anecdote (断易天机)",
    "### Zhu Xi commentary",
  ];
  let maxEnglish = 0;
  let maxBilingual = 0;
  let damagedYiLinCount = 0;

  for (const primary of corpus) {
    for (const changing of corpus) {
      const yiLin = primary.yilin[`之${changing.name}`];
      const english = reflection.buildCanonicalSourcePacket({
        primaryNumber: primary.num,
        changingNumber: changing.num,
        locale: "en",
      }).text;
      const chinese = reflection.buildCanonicalSourcePacket({
        primaryNumber: primary.num,
        changingNumber: changing.num,
        locale: "zh",
      }).text;
      const bilingual = reflection.buildCanonicalSourcePacket({
        primaryNumber: primary.num,
        changingNumber: changing.num,
        locale: "bilingual",
      }).text;

      for (const text of [english, chinese, bilingual]) {
        assert.ok(text.includes(primary.guaci.trim()), `${primary.num}->${changing.num} primary Judgment`);
        assert.ok(text.includes(primary.daxiang.trim()), `${primary.num}->${changing.num} primary Image`);
        assert.ok(text.includes(changing.guaci.trim()), `${primary.num}->${changing.num} changing Judgment`);
        assert.ok(text.includes(changing.daxiang.trim()), `${primary.num}->${changing.num} changing Image`);
        const damagedVerse = /\[\s*\]|\uFFFD|[\uE000-\uF8FF]/u.test(yiLin.verse);
        if (damagedVerse) {
          damagedYiLinCount += 1;
          assert.ok(text.includes("the Yi Lin verse is unavailable for this canonical pair."));
          assert.equal(text.includes(yiLin.verse.trim()), false, `${primary.num}->${changing.num} damaged Yi Lin verse`);
        } else {
          assert.ok(text.includes(yiLin.verse.trim()), `${primary.num}->${changing.num} Yi Lin verse`);
          const note = yiLin.an || yiLin.note;
          if (note && !/\[\s*\]|\uFFFD|[\uE000-\uF8FF]/u.test(note)) {
            assert.ok(text.includes(note.trim()), `${primary.num}->${changing.num} Yi Lin note`);
          }
        }
        for (const heading of forbiddenHeadings) assert.equal(text.includes(heading), false, heading);
      }
      assert.ok(english.includes(primary.authorities_en.yangtiancai_yiwen.trim()));
      assert.ok(english.includes(changing.authorities_en.yangtiancai_yiwen.trim()));
      assert.ok(chinese.includes(primary.authorities.yangtiancai_yiwen.trim()));
      assert.ok(chinese.includes(changing.authorities.yangtiancai_yiwen.trim()));
      assert.ok(bilingual.includes(primary.authorities_en.yangtiancai_yiwen.trim()));
      assert.ok(bilingual.includes(primary.authorities.yangtiancai_yiwen.trim()));
      maxEnglish = Math.max(maxEnglish, english.length);
      maxBilingual = Math.max(maxBilingual, bilingual.length);
    }
  }

  assert.ok(maxEnglish < 5000, `English compact packet max ${maxEnglish}`);
  assert.ok(maxBilingual < 6500, `bilingual compact packet max ${maxBilingual}`);
  assert.ok(damagedYiLinCount > 0, "the corpus fixture must exercise the damaged-source fail-closed path");
  for (const locale of ["ja", "es", "ar", "id"]) {
    const packet = reflection.buildCanonicalSourcePacket({
      primaryNumber: 19,
      changingNumber: 5,
      locale,
    }).text;
    assert.ok(packet.includes(`Fallback: no ${locale} source translation is bundled`));
    assert.ok(packet.includes(corpus[18].authorities_en.yangtiancai_yiwen.trim()));
  }
});

test("token budgets are 1200 for ordinary locales and 1600 for bilingual", () => {
  for (const locale of reflection.DIVINE_LOCALES) {
    assert.equal(reflection.maxTokensForLocale(locale), locale === "bilingual" ? 1600 : 1200);
  }
});

test("prompt character ceilings are locale-aware and forbid source-packet repetition", () => {
  for (const locale of reflection.DIVINE_LOCALES) {
    const expectedLimit = locale === "bilingual"
      ? 2400
      : ["zh", "zh-Hant", "ja", "ko"].includes(locale)
        ? 1000
        : 1400;
    assert.equal(reflection.responseCharacterLimit(locale), expectedLimit);
    const prompt = reflection.buildReflectionPrompt({
      question: "A bounded prompt contract",
      primaryNumber: 19,
      moving: [],
      locale,
    });
    assert.ok(prompt.includes(`near ${expectedLimit} Unicode characters`), locale);
    assert.ok(prompt.includes("not permission to truncate a section"), locale);
    assert.ok(prompt.includes("cite it with exactly one canonical section label"), locale);
    assert.ok(prompt.includes("Do not repeat the source packet."), locale);
    assert.ok(prompt.includes("Quote only the one short phrase required above."), locale);
    assert.equal(prompt.includes("3500 characters"), false, locale);
  }
});

test("complete reflection validation requires four contentful sections and a canonical source citation", () => {
  const request = {
    question: "What should I protect?",
    primaryNumber: 19,
    changingNumber: 11,
    moving: [1],
    locale: "en",
  };
  const valid = reflection.validateReflectionContent(
    completeReflection(corpus[18].guaci.trim()),
    request,
  );
  assert.deepEqual(valid, {
    ok: true,
    sectionCount: 4,
    hasNamedSourceCitation: true,
    hasCanonicalSourceQuote: true,
  });

  const missingSection = reflection.validateReflectionContent(
    completeReflection(corpus[18].guaci.trim()).replace(
      "## One thing to try\n\nName one small step that remains within your control.\n\n",
      "",
    ),
    request,
  );
  assert.equal(missingSection.ok, false);
  assert.equal(missingSection.sectionCount, 3);

  const inventedQuote = reflection.validateReflectionContent(
    completeReflection("This sentence is not in the canonical source packet."),
    request,
  );
  assert.equal(inventedQuote.ok, false);
  assert.equal(inventedQuote.hasNamedSourceCitation, true);
  assert.equal(inventedQuote.hasCanonicalSourceQuote, false);

  const commonThreeCharacters = reflection.validateReflectionContent(
    completeReflection(compactHanForTest(corpus[18].guaci).slice(0, 3)),
    request,
  );
  assert.equal(commonThreeCharacters.ok, false);
  assert.equal(commonThreeCharacters.hasCanonicalSourceQuote, false);

  const mismatchedCitation = reflection.validateReflectionContent(
    completeReflection(corpus[18].guaci.trim()).replace("Judgment (original)", "Image (original)"),
    request,
  );
  assert.equal(mismatchedCitation.ok, false);
  assert.equal(mismatchedCitation.hasNamedSourceCitation, true);
  assert.equal(mismatchedCitation.hasCanonicalSourceQuote, false);
});

test("canonical source citations bind each supported quote style to one exact same-paragraph label", () => {
  const request = {
    question: "What should I protect?",
    primaryNumber: 19,
    changingNumber: 11,
    moving: [1],
    locale: "en",
  };
  const quote = corpus[18].guaci.trim();
  const styles = [
    ["“", "”"],
    ['"', '"'],
    ["‘", "’"],
    ["'", "'"],
    ["«", "»"],
    ["「", "」"],
    ["『", "』"],
    ["„", "“"],
  ];

  for (const [opening, closing] of styles) {
    const content = completeReflection(quote).replace(`“${quote}”`, `${opening}${quote}${closing}`);
    assert.equal(reflection.validateReflectionContent(content, request).ok, true, `${opening}${closing}`);
  }

  const packet = reflection.buildCanonicalSourcePacket(request);
  const translationQuote = packet.primary.authorities_en.yangtiancai_yiwen.split(/\s+/).slice(0, 5).join(" ");
  const yiLinQuote = packet.text.match(/### Jiao Shi Yi Lin[^\n]*\n#### Verse\n([^\n]+)/)?.[1];
  assert.ok(yiLinQuote);
  for (const [sourceQuote, label] of [
    [packet.primary.guaci, "Judgment (original)"],
    [packet.primary.daxiang, "Image (original)"],
    [translationQuote, "Reference translation"],
    [yiLinQuote, "Jiao Shi Yi Lin"],
  ]) {
    const content = completeReflection(quote).replace(
      `“${quote}” (Judgment (original))`,
      `“${sourceQuote}” (${label})`,
    );
    assert.equal(reflection.validateReflectionContent(content, request).ok, true, label);
  }

  const markdownAdjacent = completeReflection(quote).replace(
    `“${quote}” (Judgment (original))`,
    `“${quote}” — **Judgment (original)**`,
  );
  assert.equal(reflection.validateReflectionContent(markdownAdjacent, request).ok, true);

  const labelBeforeQuote = completeReflection(quote).replace(
    `“${quote}” (Judgment (original))`,
    `[Judgment (original)]: “${quote}”`,
  );
  assert.equal(reflection.validateReflectionContent(labelBeforeQuote, request).ok, true);

  const oneSoftLineBreak = completeReflection(quote).replace(
    `“${quote}” (Judgment (original))`,
    `“${quote}”\n(Judgment (original))`,
  );
  assert.equal(reflection.validateReflectionContent(oneSoftLineBreak, request).ok, true);

  const wrongAdjacentRightElsewhere = completeReflection(quote).replace(
    "(Judgment (original)) is worth holding",
    "(Image (original)) is worth holding; Judgment (original) appears elsewhere but is not bound to the quote",
  );
  assert.equal(reflection.validateReflectionContent(wrongAdjacentRightElsewhere, request).ok, false);

  const twoAdjacentLabels = completeReflection(quote).replace(
    "(Judgment (original))",
    "(Judgment (original); Image (original))",
  );
  assert.equal(reflection.validateReflectionContent(twoAdjacentLabels, request).ok, false);

  const repeatedLabel = completeReflection(quote).replace(
    "(Judgment (original))",
    "(Judgment (original); Judgment (original))",
  );
  assert.equal(reflection.validateReflectionContent(repeatedLabel, request).ok, false);

  const inventedLabeledQuote = completeReflection(quote).replace(
    `“${quote}” (Judgment (original))`,
    `“This sentence is invented.” (Judgment (original)) while “${quote}” is left unlabelled`,
  );
  assert.equal(reflection.validateReflectionContent(inventedLabeledQuote, request).ok, false);

  const wordGap = completeReflection(quote).replace(
    `“${quote}” (Judgment (original))`,
    `“${quote}” is from Judgment (original)`,
  );
  assert.equal(reflection.validateReflectionContent(wordGap, request).ok, true);

  const blankLineGap = completeReflection(quote).replace(
    `“${quote}” (Judgment (original))`,
    `“${quote}”\n\n(Judgment (original))`,
  );
  assert.equal(reflection.validateReflectionContent(blankLineGap, request).ok, false);

  const distantSameParagraphLabel = completeReflection(quote).replace(
    `“${quote}” (Judgment (original))`,
    `“${quote}” ${"remains grounded in the supplied situation ".repeat(3)}Judgment (original)`,
  );
  assert.equal(reflection.validateReflectionContent(distantSameParagraphLabel, request).ok, false);

  const codeSpan = completeReflection(quote).replace(`“${quote}”`, `\`${quote}\``);
  assert.equal(reflection.validateReflectionContent(codeSpan, request).ok, false);

  const interleavedNoise = compactHanForTest(quote).slice(0, 4).split("").join("x");
  assert.equal(reflection.validateReflectionContent(completeReflection(interleavedNoise), request).ok, false);

  const broadOrLocalizedLabel = completeReflection(quote).replace(
    "(Judgment (original))",
    "(卦辞) because this judgment matters",
  );
  const broadResult = reflection.validateReflectionContent(broadOrLocalizedLabel, request);
  assert.equal(broadResult.ok, false);
  assert.equal(broadResult.hasNamedSourceCitation, false);

  const caseDrift = completeReflection(quote).replace("Judgment (original)", "judgment (original)");
  assert.equal(reflection.validateReflectionContent(caseDrift, request).ok, false);
});

test("canonical changing number matches every primary hexagram and moving-line position", () => {
  const byBinary = new Map(corpus.map((hexagram) => [hexagram.binary, hexagram]));
  for (const primary of corpus) {
    assert.equal(reflection.expectedChangingHexagramNumber(primary.num, []), undefined);
    for (let position = 1; position <= 6; position += 1) {
      const binary = primary.binary.split("");
      const index = 6 - position;
      binary[index] = binary[index] === "0" ? "1" : "0";
      const expected = byBinary.get(binary.join(""));
      assert.ok(expected, `${primary.num} line ${position} has canonical changing hexagram`);
      assert.equal(reflection.expectedChangingHexagramNumber(primary.num, [position]), expected.num);
    }
  }
  assert.throws(
    () => reflection.expectedChangingHexagramNumber(19, [1, 1]),
    /unique integers/,
  );
});

test("requestReflection enforces a real timeout with one fetch and no retry", async () => {
  let calls = 0;
  const fetchImpl = async (_url, init) => {
    calls += 1;
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    });
  };
  const { logs } = await captureConsole(async () => {
    await assert.rejects(
      reflection.requestReflection(makeEnv(), {
        route: "rest",
        question: "timeout test",
        primaryNumber: 19,
        changingNumber: 11,
        moving: [1],
        locale: "en",
      }, { fetchImpl, timeoutMs: 5 }),
      (error) => error.code === "upstream_timeout" && error.retryable === true && error.httpStatus === 504,
    );
  });
  assert.equal(calls, 1);
  assert.equal(logs.length, 1);
  assert.equal(JSON.parse(logs[0]).status, "upstream_timeout");
});

test("requestReflection maps a stalled JSON body abort to upstream_timeout", async () => {
  let calls = 0;
  const fetchImpl = async (_url, init) => {
    calls += 1;
    const body = new ReadableStream({
      start(controller) {
        init.signal.addEventListener(
          "abort",
          () => controller.error(new DOMException("aborted", "AbortError")),
          { once: true },
        );
      },
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
  };
  await captureConsole(async () => {
    await assert.rejects(
      reflection.requestReflection(makeEnv(), {
        route: "rest",
        question: "body timeout test",
        primaryNumber: 19,
        changingNumber: 11,
        moving: [1],
        locale: "en",
      }, { fetchImpl, timeoutMs: 5 }),
      (error) => error.code === "upstream_timeout" && error.httpStatus === 504,
    );
  });
  assert.equal(calls, 1);
});

test("requestReflection propagates external cancellation upstream and distinguishes it from timeout", async () => {
  const external = new AbortController();
  let upstreamAborted = false;
  const fetchImpl = async (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => {
      upstreamAborted = true;
      reject(new DOMException("aborted", "AbortError"));
    }, { once: true });
  });
  const pending = captureConsole(() => reflection.requestReflection(makeEnv(), {
    route: "rest",
    question: "cancel test",
    primaryNumber: 19,
    changingNumber: 11,
    moving: [1],
    locale: "en",
  }, { fetchImpl, timeoutMs: 1000, signal: external.signal }));
  external.abort("user left");
  await assert.rejects(
    pending,
    (error) => error.code === "request_cancelled" && error.httpStatus === 499 && error.retryable === false,
  );
  assert.equal(upstreamAborted, true);
});

test("requestReflection retries one structurally incomplete draft and accepts only a newly validated response", async () => {
  const request = {
    route: "rest",
    question: "completeness test",
    primaryNumber: 19,
    changingNumber: 11,
    moving: [1],
    locale: "en",
  };
  let calls = 0;
  const recovered = completeReflection(corpus[18].guaci.trim());
  const { value, logs } = await captureConsole(() => reflection.requestReflection(makeEnv(), request, {
    fetchImpl: async (_url, init) => {
      calls += 1;
      if (calls === 1) return successfulUpstream("One unstructured paragraph.");
      const retryPayload = JSON.parse(init.body);
      assert.ok(retryPayload.messages[1].content.includes("## Strict retry contract"));
      assert.equal(retryPayload.messages[1].content.includes("One unstructured paragraph."), false);
      return successfulUpstream(recovered);
    },
  }));
  assert.equal(calls, 2);
  assert.equal(value.content, recovered);
  const retryLog = logs
    .map((line) => JSON.parse(line))
    .find((entry) => entry.event === "reflection_validation_retry");
  assert.deepEqual(retryLog, {
    level: "warn",
    event: "reflection_validation_retry",
    route: "rest",
    locale: "en",
    next_attempt: 2,
  });
  assert.ok(logs.some((line) => JSON.parse(line).status === "success_after_validation_retry"));
  assert.ok(logs.some((line) => {
    const entry = JSON.parse(line);
    return entry.status === "success_after_validation_retry" && entry.level === "info";
  }));
  assert.equal(logs.join("\n").includes(request.question), false);
});

test("requestReflection repairs one source-binding-only miss without a second generation", async () => {
  const request = {
    route: "rest",
    question: "source binding repair test",
    primaryNumber: 19,
    changingNumber: 11,
    moving: [1],
    locale: "en",
  };
  const sourceMiss = completeReflection("a paraphrase that is not present in the canonical packet");
  assert.deepEqual(reflection.validateReflectionContent(sourceMiss, request), {
    ok: false,
    sectionCount: 4,
    hasNamedSourceCitation: true,
    hasCanonicalSourceQuote: false,
  });

  let calls = 0;
  const { value, logs } = await captureConsole(() => reflection.requestReflection(makeEnv(), request, {
    fetchImpl: async () => {
      calls += 1;
      return successfulUpstream(sourceMiss);
    },
  }));

  assert.equal(calls, 1);
  assert.equal(reflection.validateReflectionContent(value.content, request).ok, true);
  assert.ok(logs.some((line) => JSON.parse(line).event === "reflection_source_binding_repaired"));
  assert.ok(logs.some((line) => JSON.parse(line).status === "success_after_source_binding_repair"));
  assert.equal(logs.join("\n").includes(request.question), false);
});

test("requestReflection fails closed after two incomplete drafts without logging private content", async () => {
  const request = {
    route: "rest",
    question: "completeness test",
    primaryNumber: 19,
    changingNumber: 11,
    moving: [1],
    locale: "en",
  };
  let calls = 0;
  const { logs } = await captureConsole(async () => {
    await assert.rejects(
      reflection.requestReflection(makeEnv(), request, {
        fetchImpl: async () => {
          calls += 1;
          return successfulUpstream("One unstructured paragraph.");
        },
      }),
      (error) => error.code === "incomplete_upstream_response" && error.retryable === true,
    );
  });
  assert.equal(calls, 2);
  const validationLogs = logs
    .map((line) => JSON.parse(line))
    .filter((entry) => entry.event === "reflection_validation_failed");
  assert.equal(validationLogs.length, 2);
  for (const validationLog of validationLogs) {
    assert.deepEqual(validationLog, {
      level: "warn",
      event: "reflection_validation_failed",
      route: "rest",
      locale: "en",
      section_count: 0,
      has_named_source_citation: false,
      has_canonical_source_quote: false,
    });
  }
  assert.equal(logs.join("\n").includes(request.question), false);
});

test("requestReflection does not treat the character target as a hard ceiling", async () => {
  const request = {
    route: "rest",
    question: "long complete response test",
    primaryNumber: 19,
    changingNumber: 11,
    moving: [1],
    locale: "en",
  };
  const longButComplete = completeReflection(corpus[18].guaci.trim(), "x".repeat(1800));
  const { value } = await captureConsole(() => reflection.requestReflection(makeEnv(), request, {
    fetchImpl: async () => successfulUpstream(longButComplete),
  }));
  assert.equal(value.content, longButComplete);
  assert.ok(value.outputChars > reflection.responseCharacterLimit("en"));
});

test("REST uses canonical local sources, parses non-empty JSON before success, and logs no private fields", async () => {
  const kv = makeKv();
  const ctx = makeCtx();
  let calls = 0;
  let upstreamPayload;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    calls += 1;
    upstreamPayload = JSON.parse(init.body);
    return successfulUpstream();
  };
  try {
    const { value: response, logs } = await captureConsole(async () => {
      const result = await worker.fetch(restRequest(), makeEnv(kv), ctx);
      await ctx.drain();
      return result;
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(calls, 1);
    assert.equal(upstreamPayload.model, "gpt-5.5");
    assert.equal(upstreamPayload.max_tokens, 1200);
    assert.equal(upstreamPayload.stream, false);
    const prompt = upstreamPayload.messages[1].content;
    assert.equal(prompt.includes("MALICIOUS_CLIENT_AUTHORITY"), false);
    assert.ok(prompt.includes(corpus[18].guaci.trim()));
    assert.ok(prompt.includes(corpus[10].guaci.trim()));
    assert.ok(prompt.includes(corpus[18].authorities_en.yangtiancai_yiwen.trim()));
    assert.ok(prompt.includes(corpus[10].authorities_en.yangtiancai_yiwen.trim()));
    assert.ok(prompt.includes(corpus[18].yilin[`之${corpus[10].name}`].verse.trim()));
    assert.equal(prompt.includes("### Overview (Yang Tian Cai 题解)"), false);
    assert.ok(logs.some((line) => JSON.parse(line).event === "reflection_timing"));
    const usagePuts = kv.puts.filter(({ key }) => key.startsWith("usage:v2:"));
    assert.equal(usagePuts.length, 1);
    assert.ok(usagePuts[0].key.includes(":api_divine:success:"));
    assert.ok(usagePuts[0].key.includes(":latency_under_8s:"));
    const quotaPuts = kv.puts.filter(({ key }) => !key.startsWith("usage:v2:"));
    assert.equal(quotaPuts.length, 1);
    assert.equal(quotaPuts[0].value, "1");
    for (const line of logs) {
      assert.equal(line.includes("QUESTION_PRIVATE_MARKER"), false);
      assert.equal(line.includes("test-device-private-marker"), false);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("quota and health logs do not echo exception or reading text", async () => {
  const kv = makeKv();
  kv.get = async () => {
    throw new Error("QUOTA_PRIVATE_MARKER");
  };
  const env = {
    ...makeEnv(kv),
    HEALTH_READ_KEY: "health-test-key",
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => successfulUpstreamForRequest(init, "HEALTH_READING_PRIVATE_MARKER");
  try {
    const { logs } = await captureConsole(async () => {
      const restCtx = makeCtx();
      const restResponse = await worker.fetch(restRequest(), env, restCtx);
      assert.equal(restResponse.status, 200);
      await restCtx.drain();

      const healthCtx = makeCtx();
      const healthResponse = await worker.fetch(new Request("https://worker.test/api/health/divine", {
        headers: { Authorization: "Bearer health-test-key" },
      }), env, healthCtx);
      assert.equal(healthResponse.status, 200);
      await healthCtx.drain();
    });
    for (const line of logs) {
      assert.equal(line.includes("QUOTA_PRIVATE_MARKER"), false);
      assert.equal(line.includes("HEALTH_READING_PRIVATE_MARKER"), false);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("REST treats bian_num equal to the primary as no changing hexagram", async () => {
  let upstreamPayload;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    upstreamPayload = JSON.parse(init.body);
    return successfulUpstream();
  };
  try {
    await captureConsole(async () => {
      const response = await worker.fetch(restRequest({ bian_num: 19, moving_yao: 0 }), makeEnv(), makeCtx());
      assert.equal(response.status, 200);
    });
    const prompt = upstreamPayload.messages[1].content;
    assert.ok(prompt.includes("No changing hexagram is present; treat this as a stable pattern."));
    assert.ok(prompt.includes("Not applicable without a changing hexagram."));
    assert.equal(prompt.includes("临之临"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("REST rejects a changing hexagram inconsistent with the primary and moving line", async () => {
  const kv = makeKv();
  let calls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls += 1;
    return successfulUpstream();
  };
  try {
    const response = await worker.fetch(restRequest({ bian_num: 5 }), makeEnv(kv), makeCtx());
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal((await response.json()).error, "invalid_request");
    assert.equal(calls, 0);
    assert.equal(kv.puts.length, 0);

    const sameNumberWithMoving = await worker.fetch(
      restRequest({ bian_num: 19, moving_yao: 1 }),
      makeEnv(kv),
      makeCtx(),
    );
    assert.equal(sameNumberWithMoving.status, 400);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

for (const scenario of [
  {
    name: "empty content",
    response: () => Response.json({ choices: [{ message: { content: "   " } }] }),
    expectedError: "empty_upstream_response",
    expectedStatus: 502,
  },
  {
    name: "invalid JSON",
    response: () => new Response("not-json", { status: 200, headers: { "Content-Type": "application/json" } }),
    expectedError: "invalid_upstream_response",
    expectedStatus: 502,
  },
  {
    name: "upstream 429",
    response: () => new Response("provider detail must not escape", { status: 429 }),
    expectedError: "upstream_unavailable",
    expectedStatus: 502,
    expectedUpstreamStatus: 429,
  },
  {
    name: "upstream 5xx",
    response: () => new Response("provider detail must not escape", { status: 503 }),
    expectedError: "upstream_unavailable",
    expectedStatus: 502,
    expectedUpstreamStatus: 503,
  },
  {
    name: "timeout",
    response: async () => { throw new DOMException("aborted", "AbortError"); },
    expectedError: "upstream_timeout",
    expectedStatus: 504,
  },
  {
    name: "token truncation",
    response: () => Response.json({
      choices: [{ message: { content: "Partial but non-empty" }, finish_reason: "length" }],
    }),
    expectedError: "invalid_upstream_response",
    expectedStatus: 502,
  },
]) {
  test(`REST ${scenario.name} fails closed with one fetch and no success event`, async () => {
    const kv = makeKv();
    const ctx = makeCtx();
    let calls = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (...args) => {
      calls += 1;
      return scenario.response(...args);
    };
    try {
      const { value: response } = await captureConsole(async () => {
        const result = await worker.fetch(restRequest(), makeEnv(kv), ctx);
        await ctx.drain();
        return result;
      });
      assert.equal(response.status, scenario.expectedStatus);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
      const payload = await response.json();
      assert.equal(payload.error, scenario.expectedError);
      assert.equal(payload.retryable, true);
      assert.equal(payload.upstream_status, scenario.expectedUpstreamStatus);
      assert.equal(calls, 1);
      assert.equal(kv.puts.some(({ key }) => key.includes(":api_divine:success:")), false);
      assert.ok(kv.puts.some(({ key }) => key.includes(":api_divine:upstream_error:")));
      assert.equal(kv.puts.some(({ key }) => !key.startsWith("usage:v2:")), false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}

test("REST timeout or upstream failure does not charge quota and a later successful retry charges exactly once", async () => {
  const kv = makeKv();
  let attempts = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1) return new Response("unavailable", { status: 503 });
    return successfulUpstream();
  };
  try {
    const firstCtx = makeCtx();
    const first = await captureConsole(async () => {
      const response = await worker.fetch(restRequest(), makeEnv(kv), firstCtx);
      await firstCtx.drain();
      return response;
    }).then(({ value }) => value);
    assert.equal(first.status, 502);
    assert.equal((await first.json()).error, "upstream_unavailable");
    assert.equal(kv.puts.some(({ key }) => !key.startsWith("usage:v2:")), false);

    const secondCtx = makeCtx();
    const second = await captureConsole(async () => {
      const response = await worker.fetch(restRequest(), makeEnv(kv), secondCtx);
      await secondCtx.drain();
      return response;
    }).then(({ value }) => value);
    assert.equal(second.status, 200);
    assert.equal((await second.json()).quota.used, 1);
    const quotaPuts = kv.puts.filter(({ key }) => !key.startsWith("usage:v2:"));
    assert.equal(quotaPuts.length, 1);
    assert.equal(quotaPuts[0].value, "1");
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("REST hides one structural upstream miss and commits quota and success usage exactly once", async () => {
  const kv = makeKv();
  const ctx = makeCtx();
  let attempts = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    attempts += 1;
    if (attempts === 1) return successfulUpstream("One unstructured paragraph.");
    return successfulUpstreamForRequest(init);
  };
  try {
    const { value: response, logs } = await captureConsole(async () => {
      const result = await worker.fetch(restRequest(), makeEnv(kv), ctx);
      await ctx.drain();
      return result;
    });
    assert.equal(response.status, 200);
    assert.equal(attempts, 2);
    const payload = await response.json();
    assert.ok(payload.content.includes("## A line worth holding"));
    assert.equal(payload.quota.used, 1);
    const quotaPuts = kv.puts.filter(({ key }) => !key.startsWith("usage:v2:"));
    assert.equal(quotaPuts.length, 1);
    assert.equal(quotaPuts[0].value, "1");
    const usagePuts = kv.puts.filter(({ key }) => key.startsWith("usage:v2:"));
    assert.equal(usagePuts.length, 1);
    assert.ok(usagePuts[0].key.includes(":api_divine:success:"));
    assert.equal(usagePuts[0].key.includes(":upstream_error:"), false);
    assert.ok(logs.some((line) => JSON.parse(line).event === "reflection_validation_retry"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MCP daily limit is a structured non-retryable tool error and does not call upstream", async () => {
  const kv = makeKv();
  const baseGet = kv.get.bind(kv);
  kv.get = async (key) => key.startsWith("mcp:mcp-limit-device:") ? "30" : baseGet(key);
  let calls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls += 1;
    return successfulUpstream();
  };
  try {
    const ctx = makeCtx();
    const response = await captureConsole(async () => {
      const result = await worker.fetch(mcpRequest({
        question: "Daily limit contract",
        locale: "en",
        device_id: "mcp-limit-device",
      }), makeEnv(kv), ctx);
      await ctx.drain();
      return result;
    }).then(({ value }) => value);
    const rpc = await response.json();
    assert.equal(rpc.result.isError, true);
    assert.deepEqual(JSON.parse(rpc.result.content[0].text), {
      error: "daily_limit",
      retryable: false,
      used: 30,
      limit: 30,
    });
    assert.deepEqual(rpc.result.structuredContent, {
      error: "daily_limit",
      retryable: false,
      used: 30,
      limit: 30,
    });
    assert.equal(calls, 0);
    assert.equal(kv.puts.some(({ key }) => !key.startsWith("usage:v2:")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("cast_hexagram returns a bounded Yarrow Chinese reading aid and English authority preview", async () => {
  for (let number = 1; number <= 64; number += 1) {
    const response = await worker.fetch(
      mcpToolRequest("cast_hexagram", {
        question: "Plain-language source preview contract",
        method: "random",
        seed: number - 1,
      }),
      makeEnv(),
      makeCtx(),
    );
    assert.equal(response.status, 200);
    const rpc = await response.json();
    const payload = JSON.parse(rpc.result.content[0].text);
    const preview = payload.source_preview?.plain_language;
    assert.ok(preview?.zh?.trim(), `${number}: Chinese plain-language preview is missing`);
    assert.ok(preview?.en?.trim(), `${number}: English plain-language preview is missing`);
    assert.deepEqual(
      preview?.source,
      {
        zh: "yarrow_reader_aid",
        en: "yang_tian_cai_translation",
      },
      `${number}: source provenance must remain explicit and language-specific`,
    );
    assert.ok(
      Array.from(preview.zh).length >= 40 && Array.from(preview.zh).length <= 95,
      `${number}: Chinese reading aid must remain within 40–95 characters`,
    );
    assert.equal(
      Array.from(preview.zh).filter((character) => character === "？").length,
      1,
      `${number}: Chinese reading aid must end in one ordinary reflection question`,
    );
    for (const token of ["元亨", "利贞", "涉大川", "不家食", "有攸往", "本卦"]) {
      assert.equal(
        preview.zh.includes(token),
        false,
        `${number}: Chinese reading aid leaked classical shorthand ${token}`,
      );
    }
    assert.ok(
      Array.from(preview.en).length <= 280,
      `${number}: English plain-language preview exceeds 280 characters`,
    );
    assert.notEqual(preview.zh, payload.source_preview.original_judgment);
    assert.notEqual(preview.en, payload.source_preview.original_judgment);
  }
});

test("public Yi Lin lookups restore witnessed text and omit damaged source glyphs", async () => {
  const correctedResponse = await worker.fetch(
    mcpToolRequest("lookup_yilin", { primary_number: 33, changing_number: 44 }),
    makeEnv(),
    makeCtx(),
  );
  const correctedRpc = await correctedResponse.json();
  const corrected = JSON.parse(correctedRpc.result.content[0].text);
  assert.equal(corrected.yilin.verse, "陈妫敬仲，兆兴齐姜。乃适营丘，八世大昌。");

  const damagedResponse = await worker.fetch(
    mcpToolRequest("lookup_yilin", { primary_number: 1, changing_number: 4 }),
    makeEnv(),
    makeCtx(),
  );
  const damagedRpc = await damagedResponse.json();
  const damaged = JSON.parse(damagedRpc.result.content[0].text);
  assert.equal(damaged.yilin, null);

  const lookupResponse = await worker.fetch(
    mcpToolRequest("lookup_hexagram", { number: 1, locale: "both" }),
    makeEnv(),
    makeCtx(),
  );
  const lookupRpc = await lookupResponse.json();
  const lookup = JSON.parse(lookupRpc.result.content[0].text);
  assert.equal(Object.hasOwn(lookup.yilin, "之蒙"), false);
  assert.equal(
    Object.values(lookup.yilin).some((entry) => /\[\s*\]|\uFFFD|[\uE000-\uF8FF]/u.test(entry.verse ?? "")),
    false,
  );
});

test("MCP bilingual divine uses the shared 1600-token prompt and no-store", async () => {
  let calls = 0;
  let upstreamPayload;
  const kv = makeKv();
  const ctx = makeCtx();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    calls += 1;
    upstreamPayload = JSON.parse(init.body);
    return successfulUpstreamForRequest(init, "Bilingual result");
  };
  try {
    const { value: response } = await captureConsole(async () => {
      const result = await worker.fetch(mcpRequest({
        question: "How should I approach this?",
        method: "coins",
        seed: "shared-canonical-test",
        locale: "bilingual",
        device_id: "mcp-test-device",
      }), makeEnv(kv), ctx);
      await ctx.drain();
      return result;
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(calls, 1);
    assert.equal(upstreamPayload.max_tokens, 1600);
    assert.equal(upstreamPayload.stream, false);
    assert.equal(upstreamPayload.messages[1].content.includes("### Overview (Yang Tian Cai 题解)"), false);
    const rpc = await response.json();
    assert.equal(rpc.result.isError, undefined);
    assert.ok(rpc.result.content[0].text.includes("Bilingual result"));
    const usagePuts = kv.puts.filter(({ key }) => key.startsWith("usage:v2:"));
    assert.equal(usagePuts.length, 1);
    assert.ok(usagePuts[0].key.includes(":mcp_tool_divine:success:"));
    assert.ok(usagePuts[0].key.includes(":latency_under_8s:"));
    const quotaPuts = kv.puts.filter(({ key }) => !key.startsWith("usage:v2:"));
    assert.equal(quotaPuts.length, 1);
    assert.equal(quotaPuts[0].value, "1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MCP timeout is an explicit retryable error with one fetch", async () => {
  let calls = 0;
  const kv = makeKv();
  const ctx = makeCtx();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls += 1;
    throw new DOMException("aborted", "AbortError");
  };
  try {
    const { value: response } = await captureConsole(async () => {
      const result = await worker.fetch(mcpRequest({
        question: "Timeout contract",
        locale: "en",
        device_id: "mcp-timeout-device",
      }), makeEnv(kv), ctx);
      await ctx.drain();
      return result;
    });
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(calls, 1);
    const rpc = await response.json();
    assert.equal(rpc.result.isError, true);
    assert.deepEqual(JSON.parse(rpc.result.content[0].text), {
      error: "upstream_timeout",
      retryable: true,
    });
    assert.deepEqual(rpc.result.structuredContent, {
      error: "upstream_timeout",
      retryable: true,
    });
    assert.equal(kv.puts.some(({ key }) => key.includes(":mcp_tool_divine:success:")), false);
    assert.ok(kv.puts.some(({ key }) => key.includes(":mcp_tool_divine:upstream_error:")));
    assert.equal(kv.puts.some(({ key }) => !key.startsWith("usage:v2:")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

for (const upstreamStatus of [429, 503]) {
  test(`MCP upstream ${upstreamStatus} is typed, retryable, and uncharged`, async () => {
    const kv = makeKv();
    const ctx = makeCtx();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("unavailable", { status: upstreamStatus });
    try {
      const response = await captureConsole(async () => {
        const result = await worker.fetch(mcpRequest({
          question: `Upstream ${upstreamStatus} contract`,
          locale: "en",
          device_id: `mcp-${upstreamStatus}-device`,
        }), makeEnv(kv), ctx);
        await ctx.drain();
        return result;
      }).then(({ value }) => value);
      const rpc = await response.json();
      assert.equal(rpc.result.isError, true);
      assert.deepEqual(rpc.result.structuredContent, {
        error: "upstream_unavailable",
        retryable: true,
        upstream_status: upstreamStatus,
      });
      assert.deepEqual(JSON.parse(rpc.result.content[0].text), rpc.result.structuredContent);
      assert.equal(kv.puts.some(({ key }) => !key.startsWith("usage:v2:")), false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}

test("MCP notifications/cancelled aborts the matching upstream request without charging quota", async () => {
  const kv = makeKv();
  const ctx = makeCtx();
  let notifyFetchStarted;
  const fetchStarted = new Promise((resolve) => { notifyFetchStarted = resolve; });
  let upstreamAborted = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    notifyFetchStarted();
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        upstreamAborted = true;
        reject(new DOMException("aborted", "AbortError"));
      }, { once: true });
    });
  };
  try {
    const { value: responses } = await captureConsole(async () => {
      const toolPromise = worker.fetch(mcpRequest({
        question: "Cancel this reflection",
        locale: "en",
        device_id: "mcp-cancel-device",
      }), makeEnv(kv), ctx);
      await fetchStarted;
      const cancelled = await worker.fetch(mcpCancellationRequest(1), makeEnv(kv), ctx);
      const tool = await toolPromise;
      await ctx.drain();
      return { cancelled, tool };
    });
    assert.equal(responses.cancelled.status, 202);
    assert.equal(upstreamAborted, true);
    const rpc = await responses.tool.json();
    assert.equal(rpc.result.isError, true);
    assert.deepEqual(JSON.parse(rpc.result.content[0].text), {
      error: "request_cancelled",
      retryable: false,
    });
    assert.deepEqual(rpc.result.structuredContent, {
      error: "request_cancelled",
      retryable: false,
    });
    assert.equal(kv.puts.some(({ key }) => !key.startsWith("usage:v2:")), false);
    assert.equal(kv.puts.some(({ key }) => key.includes(":mcp_tool_divine:")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("requestReflectionStream keeps the timeout active after the first content event", async () => {
  let calls = 0;
  const fetchImpl = async (_url, init) => {
    calls += 1;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          "data: {\"choices\":[{\"delta\":{\"content\":\"partial\"}}]}\n\n",
        ));
        init.signal.addEventListener(
          "abort",
          () => controller.error(new DOMException("aborted", "AbortError")),
          { once: true },
        );
      },
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };

  const { value: completion } = await captureConsole(async () => {
    const result = await reflection.requestReflectionStream(makeEnv(), {
      route: "rest_stream",
      question: "stream timeout test",
      primaryNumber: 19,
      changingNumber: 11,
      moving: [1],
      locale: "en",
    }, { fetchImpl, timeoutMs: 5 });
    await assert.rejects(new Response(result.body).text(), /upstream_timeout/);
    return result.completion;
  });
  assert.equal(calls, 1);
  assert.equal(completion.ok, false);
  assert.equal(completion.status, "upstream_timeout");
});

test("cancelling the downstream reflection stream aborts the upstream reader and reports cancellation", async () => {
  let upstreamAborted = false;
  const fetchImpl = async (_url, init) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(
        "data: {\"choices\":[{\"delta\":{\"content\":\"## What this is pointing at\\n\\npartial\"}}]}\n\n",
      ));
      init.signal.addEventListener("abort", () => {
        upstreamAborted = true;
        controller.error(new DOMException("aborted", "AbortError"));
      }, { once: true });
    },
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });

  const { value: completion } = await captureConsole(async () => {
    const result = await reflection.requestReflectionStream(makeEnv(), {
      route: "rest_stream",
      question: "cancel stream test",
      primaryNumber: 19,
      changingNumber: 11,
      moving: [1],
      locale: "en",
    }, { fetchImpl, timeoutMs: 1000 });
    const reader = result.body.getReader();
    assert.equal((await reader.read()).done, false);
    await reader.cancel("user left");
    return result.completion;
  });
  assert.equal(upstreamAborted, true);
  assert.equal(completion.ok, false);
  assert.equal(completion.status, "request_cancelled");
});

test("an external AbortSignal still cancels the upstream stream after handoff", async () => {
  const external = new AbortController();
  let upstreamAborted = false;
  const fetchImpl = async (_url, init) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(
        "data: {\"choices\":[{\"delta\":{\"content\":\"## What this is pointing at\\n\\npartial\"}}]}\n\n",
      ));
      init.signal.addEventListener("abort", () => {
        upstreamAborted = true;
        controller.error(new DOMException("aborted", "AbortError"));
      }, { once: true });
    },
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });

  const { value: completion } = await captureConsole(async () => {
    const result = await reflection.requestReflectionStream(makeEnv(), {
      route: "rest_stream",
      question: "external stream cancellation",
      primaryNumber: 19,
      changingNumber: 11,
      moving: [1],
      locale: "en",
    }, { fetchImpl, timeoutMs: 1000, signal: external.signal });
    const reader = result.body.getReader();
    assert.equal((await reader.read()).done, false);
    external.abort("page hidden");
    await assert.rejects(
      reader.read(),
      (error) => error.code === "request_cancelled" && error.retryable === false,
    );
    return result.completion;
  });
  assert.equal(upstreamAborted, true);
  assert.equal(completion.ok, false);
  assert.equal(completion.status, "request_cancelled");
});

test("REST stream remains SSE pass-through with the shared canonical prompt and token budget", async () => {
  const streamContent = completeReflection(corpus[18].guaci.trim());
  const sse = `data: ${JSON.stringify({ choices: [{ delta: { content: streamContent } }] })}\n\ndata: [DONE]\n\n`;
  const splitOne = Math.floor(sse.length / 3);
  const splitTwo = Math.floor((sse.length * 2) / 3);
  const encodedChunks = [sse.slice(0, splitOne), sse.slice(splitOne, splitTwo), sse.slice(splitTwo)]
    .map((chunk) => new TextEncoder().encode(chunk));
  let calls = 0;
  let upstreamPayload;
  const kv = makeKv();
  const ctx = makeCtx();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    calls += 1;
    upstreamPayload = JSON.parse(init.body);
    return new Response(new ReadableStream({
      start(controller) {
        for (const chunk of encodedChunks) controller.enqueue(chunk);
        controller.close();
      },
    }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
  try {
    const { value, logs } = await captureConsole(async () => {
      const response = await worker.fetch(restRequest({}, "/api/divine/stream"), makeEnv(kv), ctx);
      const text = await response.text();
      await ctx.drain();
      return { response, text };
    });
    assert.equal(value.response.status, 200);
    assert.equal(value.response.headers.get("Cache-Control"), "no-store");
    assert.match(value.response.headers.get("Content-Type"), /^text\/event-stream/);
    assert.equal(value.text, sse);
    assert.equal(calls, 1);
    assert.equal(upstreamPayload.stream, true);
    assert.equal(upstreamPayload.max_tokens, 1200);
    assert.equal(upstreamPayload.messages[1].content.includes("MALICIOUS_CLIENT_AUTHORITY"), false);
    const usagePuts = kv.puts.filter(({ key }) => key.startsWith("usage:v2:"));
    assert.equal(usagePuts.length, 1);
    assert.ok(usagePuts[0].key.includes(":api_divine_stream:success:"));
    assert.ok(usagePuts[0].key.includes(":latency_under_8s:"));
    const timing = logs.map((line) => JSON.parse(line)).find((entry) => entry.event === "reflection_timing");
    assert.equal(timing.status, "success");
    assert.equal(timing.output_chars, streamContent.length);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("REST stream rejects an empty upstream body before returning SSE success", async () => {
  let calls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("", { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
  try {
    const { value: response } = await captureConsole(() => worker.fetch(
      restRequest({}, "/api/divine/stream"),
      makeEnv(),
      makeCtx(),
    ));
    assert.equal(response.status, 502);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal((await response.json()).error, "empty_upstream_response");
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("REST stream rejects a structurally incomplete completed response and does not charge quota", async () => {
  const kv = makeKv();
  const ctx = makeCtx();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    "data: {\"choices\":[{\"delta\":{\"content\":\"One unstructured paragraph.\"}}]}\n\ndata: [DONE]\n\n",
    { status: 200, headers: { "Content-Type": "text/event-stream" } },
  );
  try {
    const response = await captureConsole(() => worker.fetch(
      restRequest({}, "/api/divine/stream"),
      makeEnv(kv),
      ctx,
    )).then(({ value }) => value);
    await ctx.drain();
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error, "incomplete_upstream_response");
    assert.equal(kv.puts.some(({ key }) => !key.startsWith("usage:v2:")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

for (const scenario of [
  {
    name: "a JSON error response with HTTP 200",
    response: () => Response.json({ error: "provider failed" }),
    expectedError: "invalid_upstream_response",
  },
  {
    name: "a DONE-only event stream",
    response: () => new Response("data: [DONE]\n\n", {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    }),
    expectedError: "empty_upstream_response",
  },
  {
    name: "an explicit SSE error event",
    response: () => new Response("event: error\ndata: {\"error\":\"provider failed\"}\n\n", {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    }),
    expectedError: "upstream_unavailable",
  },
]) {
  test(`REST stream rejects ${scenario.name} before returning SSE success`, async () => {
    const kv = makeKv();
    const ctx = makeCtx();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => scenario.response();
    try {
      const response = await captureConsole(() => worker.fetch(
        restRequest({}, "/api/divine/stream"),
        makeEnv(kv),
        ctx,
      )).then(({ value }) => value);
      await ctx.drain();
      assert.equal(response.status, 502);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
      assert.equal((await response.json()).error, scenario.expectedError);
      assert.equal(kv.puts.some(({ key }) => key.includes(":api_divine_stream:success:")), false);
      assert.ok(kv.puts.some(({ key }) => key.includes(":api_divine_stream:upstream_error:")));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}

test("REST stream requires a DONE event and never records partial content as success", async () => {
  const kv = makeKv();
  const ctx = makeCtx();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    "data: {\"choices\":[{\"delta\":{\"content\":\"partial\"}}]}\n\n",
    { status: 200, headers: { "Content-Type": "text/event-stream" } },
  );
  try {
    await captureConsole(async () => {
      const response = await worker.fetch(
        restRequest({}, "/api/divine/stream"),
        makeEnv(kv),
        ctx,
      );
      assert.equal(response.status, 200);
      await assert.rejects(response.text(), /invalid_upstream_response/);
      await ctx.drain();
    });
    assert.equal(kv.puts.some(({ key }) => key.includes(":api_divine_stream:success:")), false);
    assert.ok(kv.puts.some(({ key }) => key.includes(":api_divine_stream:upstream_error:")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("REST stream fails closed when a later event reports token truncation", async () => {
  const kv = makeKv();
  const ctx = makeCtx();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(
        "data: {\"choices\":[{\"delta\":{\"content\":\"partial\"}}]}\n\n",
      ));
      controller.enqueue(new TextEncoder().encode(
        "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"length\"}]}\n\n",
      ));
      controller.close();
    },
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
  try {
    await captureConsole(async () => {
      const response = await worker.fetch(
        restRequest({}, "/api/divine/stream"),
        makeEnv(kv),
        ctx,
      );
      assert.equal(response.status, 200);
      await assert.rejects(response.text(), /invalid_upstream_response/);
      await ctx.drain();
    });
    const usagePuts = kv.puts.filter(({ key }) => key.startsWith("usage:v2:"));
    assert.equal(usagePuts.length, 1);
    assert.equal(usagePuts[0].key.includes(":api_divine_stream:success:"), false);
    assert.ok(usagePuts[0].key.includes(":api_divine_stream:upstream_error:"));
    assert.equal(usagePuts[0].key.includes(":latency_"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("every REST divine method rejection is explicitly no-store", async () => {
  for (const path of ["/api/divine", "/api/divine/stream"]) {
    const response = await worker.fetch(new Request(`https://worker.test${path}`), makeEnv(), makeCtx());
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
});
