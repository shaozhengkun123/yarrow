import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function transpile(source, label) {
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
    reportDiagnostics: true,
  });
  assert.deepEqual(result.diagnostics ?? [], [], `${label} must transpile before testing`);
  return result.outputText;
}

const usageSource = readFileSync(new URL("../src/usage.ts", import.meta.url), "utf8");
const usageOutput = transpile(usageSource, "src/usage.ts");
const usageModuleUrl = `data:text/javascript;base64,${Buffer.from(usageOutput).toString("base64")}`;

const feedbackSource = readFileSync(new URL("../src/feedback.ts", import.meta.url), "utf8");
const feedbackOutput = transpile(feedbackSource, "src/feedback.ts")
  .replace('from "./usage";', `from "${usageModuleUrl}";`);
const feedbackModuleUrl = `data:text/javascript;base64,${Buffer.from(feedbackOutput).toString("base64")}`;
const { handleFeedbackRequest } = await import(feedbackModuleUrl);
const FEEDBACK_READ_KEY = "test-only-feedback-read-key";
const FEEDBACK_RATE_KEY = "test-only-feedback-rate-secret";

class FakeKV {
  constructor({ pageSize = 1000 } = {}) {
    this.values = new Map();
    this.puts = [];
    this.pageSize = pageSize;
    this.failPutNumber = 0;
    this.failList = false;
  }

  async get(key) {
    return this.values.get(key) ?? null;
  }

  async put(key, value, options) {
    const putNumber = this.puts.length + 1;
    this.puts.push({ key, value, options });
    if (this.failPutNumber === putNumber) throw new Error("simulated put failure");
    this.values.set(key, value);
  }

  async list({ prefix = "", cursor } = {}) {
    if (this.failList) throw new Error("simulated list failure");
    const names = [...this.values.keys()].filter((key) => key.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const page = names.slice(start, start + this.pageSize);
    const next = start + page.length;
    return {
      keys: page.map((name) => ({ name })),
      list_complete: next >= names.length,
      ...(next < names.length ? { cursor: String(next) } : {}),
    };
  }
}

function uuid(index) {
  return `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function payload(overrides = {}) {
  return {
    schema_version: 1,
    submission_id: uuid(1),
    reason: "question_not_ready",
    stage: "before_cast",
    surface: "web_r",
    locale: "en",
    version: "web-feedback-v1",
    ...overrides,
  };
}

function envFor(feedback, overrides = {}) {
  return {
    FEEDBACK: feedback,
    FEEDBACK_RATE: new FakeKV(),
    FEEDBACK_RATE_KEY,
    FEEDBACK_READ_KEY,
    ...overrides,
  };
}

function requestFor(body, { origin = "https://yarrow.pages.dev", qaSource, client, contentType = "application/json", cfIp = "203.0.113.9" } = {}) {
  const headers = { "Content-Type": contentType };
  if (origin !== null) headers.Origin = origin;
  if (qaSource) headers["X-Yarrow-QA-Source"] = qaSource;
  if (client) headers["X-Yarrow-Client"] = client;
  if (cfIp) headers["CF-Connecting-IP"] = cfIp;
  return new Request("https://yarrow-oracle.example/api/feedback", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function summaryRequest(days = 1, key = FEEDBACK_READ_KEY) {
  return new Request(`https://yarrow-oracle.example/api/feedback/summary?days=${days}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
}

async function responseJson(response) {
  return JSON.parse(await response.text());
}

test("stores one natural enumerated record and returns a privacy-safe receipt", async () => {
  const kv = new FakeKV();
  const response = await handleFeedbackRequest(requestFor(payload()), envFor(kv));
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), "https://yarrow.pages.dev");

  const body = await responseJson(response);
  assert.equal(body.ok, true);
  assert.match(body.receipt.feedback_id, /^fbn_/);
  assert.equal(body.receipt.state, "received");
  assert.equal(body.receipt.deduplicated, false);
  assert.equal(kv.values.size, 2);

  const recordEntry = [...kv.values.entries()].find(([key]) => key.includes(":record:natural:"));
  assert.ok(recordEntry);
  const record = JSON.parse(recordEntry[1]);
  assert.equal(record.category, "flow");
  assert.equal(record.reason, "question_not_ready");
  assert.equal(record.summary, "The user was not ready with a question.");
  assert.equal(record.status, "triage");
  assert.equal(record.linked_backlog_id, null);
  assert.equal("question" in record, false);
  assert.equal("reading" in record, false);
  assert.equal("device_id" in record, false);
  assert.equal("qa_source" in record, false);
});

test("accepts privacy-safe post-reading helpful and relevance feedback on new reading surfaces", async () => {
  const kv = new FakeKV();
  const helpful = await handleFeedbackRequest(
    requestFor(payload({
      submission_id: uuid(11),
      reason: "answer_helpful",
      stage: "after_reading",
      surface: "web_tarot",
      version: "web-feedback-v2",
    })),
    envFor(kv),
  );
  assert.equal(helpful.status, 201);

  const notRelevant = await handleFeedbackRequest(
    requestFor(payload({
      submission_id: uuid(12),
      reason: "answer_not_relevant",
      stage: "after_reading",
      surface: "web_two_lenses",
      locale: "zh",
      version: "web-feedback-v2",
    })),
    envFor(kv),
  );
  assert.equal(notRelevant.status, 201);

  const records = [...kv.values.entries()]
    .filter(([key]) => key.includes(":record:natural:"))
    .map(([, value]) => JSON.parse(value));
  assert.deepEqual(records.map((record) => record.category).sort(), ["answer_quality", "helpful"]);
  assert.ok(records.every((record) => record.stage === "after_reading"));
  assert.ok(records.every((record) => !("question" in record) && !("reading" in record)));
});

test("accepts exact release native clients without browser Origin", async () => {
  const cases = [
    { surface: "android_app_iching", client: "android_app", index: 13 },
    { surface: "ios_app_iching", client: "ios_app", index: 14 },
    { surface: "ios_app_tarot", client: "ios_app_tarot", index: 114 },
  ];
  for (const item of cases) {
    const kv = new FakeKV();
    const response = await handleFeedbackRequest(
      requestFor(payload({
        submission_id: uuid(item.index),
        reason: "answer_not_relevant",
        stage: "after_reading",
        surface: item.surface,
        version: "native-feedback-v1",
      }), { origin: null, client: item.client }),
      envFor(kv),
    );
    assert.equal(response.status, 201, item.surface);
    const record = JSON.parse([...kv.values.values()].find((value) => value.includes('"scope":"natural"')));
    assert.equal(record.surface, item.surface);
    assert.equal(record.reason, "answer_not_relevant");
    assert.equal("client" in record, false);
    assert.equal("question" in record, false);
    assert.equal("reading" in record, false);
  }
});

test("excludes exact debug native clients before any feedback KV write", async () => {
  const cases = [
    { surface: "android_app_iching", client: "product_qa_android_debug", index: 15 },
    { surface: "android_app_iching", client: "product_qa_android_sideload", index: 115 },
    { surface: "ios_app_iching", client: "product_qa_ios_debug", index: 16 },
    { surface: "ios_app_tarot", client: "product_qa_ios_tarot_debug", index: 116 },
  ];
  for (const item of cases) {
    const kv = new FakeKV();
    const rateKv = new FakeKV();
    const response = await handleFeedbackRequest(
      requestFor(payload({
        submission_id: uuid(item.index),
        reason: "answer_helpful",
        stage: "after_reading",
        surface: item.surface,
        version: "native-feedback-v1",
      }), { origin: null, client: item.client }),
      envFor(kv, { FEEDBACK_RATE: rateKv }),
    );
    assert.equal(response.status, 200, item.surface);
    assert.equal((await responseJson(response)).receipt.state, "excluded_qa");
    assert.equal(kv.puts.length, 0);
    assert.equal(rateKv.puts.length, 0);
  }
});

test("fails closed for missing, unknown, mismatched, or browser-shaped native clients", async () => {
  const cases = [
    { label: "missing", options: { origin: null }, code: "native_client_required" },
    { label: "unknown", options: { origin: null, client: "unknown_native" }, code: "native_client_surface_mismatch" },
    { label: "platform mismatch", options: { origin: null, client: "ios_app" }, code: "native_client_surface_mismatch" },
    { label: "browser origin", options: { origin: "https://yarrow.pages.dev", client: "android_app" }, code: "native_origin_not_allowed" },
  ];
  for (const [offset, item] of cases.entries()) {
    const kv = new FakeKV();
    const response = await handleFeedbackRequest(
      requestFor(payload({
        submission_id: uuid(17 + offset),
        reason: "answer_not_relevant",
        stage: "after_reading",
        surface: "android_app_iching",
        version: "native-feedback-v1",
      }), item.options),
      envFor(kv),
    );
    assert.equal(response.status, 403, item.label);
    assert.equal((await responseJson(response)).error.code, item.code);
    assert.equal(kv.puts.length, 0);
  }
});

test("deduplicates an identical retry and conflicts on a changed payload", async () => {
  const kv = new FakeKV();
  const first = await handleFeedbackRequest(requestFor(payload()), envFor(kv));
  assert.equal(first.status, 201);

  const retry = await handleFeedbackRequest(requestFor(payload()), envFor(kv));
  assert.equal(retry.status, 200);
  assert.equal((await responseJson(retry)).receipt.deduplicated, true);
  assert.equal(kv.values.size, 2);

  const conflict = await handleFeedbackRequest(
    requestFor(payload({ reason: "technical_failure" })),
    envFor(kv),
  );
  assert.equal(conflict.status, 409);
  assert.equal((await responseJson(conflict)).error.code, "submission_id_conflict");
  assert.equal(kv.values.size, 2);
});

test("rejects sensitive, free-text, tracking, and unknown fields before any KV write", async (t) => {
  for (const field of [
    "question",
    "reading",
    "reflection",
    "journal",
    "comment",
    "text",
    "device_id",
    "ip",
    "email",
    "contact",
    "source",
    "ref",
    "utm_source",
    "url",
  ]) {
    await t.test(field, async () => {
      const kv = new FakeKV();
      const response = await handleFeedbackRequest(
        requestFor(payload({ [field]: "PRIVATE_Q_MARKER" })),
        envFor(kv),
      );
      assert.equal(response.status, 400);
      assert.equal((await responseJson(response)).error.code, "unknown_field");
      assert.equal(kv.puts.length, 0);
      assert.equal(kv.values.size, 0);
    });
  }
});

test("fails closed on malformed, oversized, and wrong-content-type requests", async () => {
  const malformedKv = new FakeKV();
  const malformed = await handleFeedbackRequest(requestFor("{"), envFor(malformedKv));
  assert.equal(malformed.status, 400);
  assert.equal((await responseJson(malformed)).error.code, "invalid_json");
  assert.equal(malformedKv.puts.length, 0);

  const oversizedKv = new FakeKV();
  const oversized = await handleFeedbackRequest(
    requestFor(payload({ version: `v${"x".repeat(5000)}` })),
    envFor(oversizedKv),
  );
  assert.equal(oversized.status, 413);
  assert.equal((await responseJson(oversized)).error.code, "payload_too_large");
  assert.equal(oversizedKv.puts.length, 0);

  const typeKv = new FakeKV();
  const wrongType = await handleFeedbackRequest(
    requestFor(payload(), { contentType: "text/plain" }),
    envFor(typeKv),
  );
  assert.equal(wrongType.status, 415);
  assert.equal((await responseJson(wrongType)).error.code, "invalid_content_type");
  assert.equal(typeKv.puts.length, 0);

  const streamedKv = new FakeKV();
  const streamedBody = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`{"schema_version":1,"padding":"${"x".repeat(3000)}`));
      controller.enqueue(new TextEncoder().encode(`${"y".repeat(3000)}"}`));
      controller.close();
    },
  });
  const streamed = await handleFeedbackRequest(
    new Request("https://yarrow-oracle.example/api/feedback", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://yarrow.pages.dev",
        "CF-Connecting-IP": "203.0.113.9",
      },
      body: streamedBody,
      duplex: "half",
    }),
    envFor(streamedKv),
  );
  assert.equal(streamed.status, 413);
  assert.equal((await responseJson(streamed)).error.code, "payload_too_large");
  assert.equal(streamedKv.puts.length, 0);
});

test("repairs a partial record/index write with the same submission id", async () => {
  const kv = new FakeKV();
  kv.failPutNumber = 2;
  const first = await handleFeedbackRequest(requestFor(payload()), envFor(kv));
  assert.equal(first.status, 503);
  assert.equal((await responseJson(first)).error.code, "feedback_store_unconfirmed");
  assert.equal(kv.values.size, 1, "record may exist even when index confirmation failed");

  kv.failPutNumber = 0;
  const retry = await handleFeedbackRequest(requestFor(payload()), envFor(kv));
  assert.equal(retry.status, 200);
  assert.equal((await responseJson(retry)).receipt.deduplicated, true);
  assert.equal(kv.values.size, 2);
  assert.equal([...kv.values.keys()].filter((key) => key.includes(":index:natural:")).length, 1);
});

test("returns retryable failure when the record itself cannot be confirmed", async () => {
  const kv = new FakeKV();
  kv.failPutNumber = 1;
  const response = await handleFeedbackRequest(requestFor(payload()), envFor(kv));
  assert.equal(response.status, 503);
  assert.equal((await responseJson(response)).error.retryable, true);
  assert.equal(kv.values.size, 0);
});

test("excludes every operational QA prefix before any KV write", async () => {
  let index = 20;
  for (const source of [
    "codex_feedback_check",
    "product_live_feedback_check",
    "product_qa_feedback",
    "qa_feedback",
    "smoke_feedback",
    "health_feedback",
    "worker_cron",
    "Product QA mixed case",
  ]) {
    const kv = new FakeKV();
    const response = await handleFeedbackRequest(
      requestFor(payload({ submission_id: uuid(index++) }), { qaSource: source }),
      envFor(kv),
    );
    assert.equal(response.status, 200, source);
    const body = await responseJson(response);
    assert.match(body.receipt.feedback_id, /^fbq_/, source);
    assert.equal(body.receipt.state, "excluded_qa", source);
    assert.equal(body.receipt.status_url, null, source);
    assert.equal(kv.puts.length, 0, source);
    assert.equal(kv.values.size, 0, source);

    const summary = await handleFeedbackRequest(
      summaryRequest(),
      envFor(kv),
    );
    assert.equal(summary.status, 200);
    assert.equal((await responseJson(summary)).total_received, 0);
  }
});

test("rejects an undeclared QA source instead of silently hiding natural feedback", async () => {
  const kv = new FakeKV();
  const response = await handleFeedbackRequest(
    requestFor(payload(), { qaSource: "campaign_user" }),
    envFor(kv),
  );
  assert.equal(response.status, 400);
  assert.equal((await responseJson(response)).error.code, "invalid_qa_source");
  assert.equal(kv.puts.length, 0);
});

test("requires a browser Origin for a natural Web submission", async () => {
  const kv = new FakeKV();
  const response = await handleFeedbackRequest(
    requestFor(payload(), { origin: null }),
    envFor(kv),
  );
  assert.equal(response.status, 403);
  assert.equal((await responseJson(response)).error.code, "origin_required");
  assert.equal(kv.puts.length, 0);
});

test("uses a daily HMAC IP subject only for an approximate five-submit abuse limit", async () => {
  const kv = new FakeKV();
  const rateKv = new FakeKV();
  rateKv.failList = true;
  const env = envFor(kv, { FEEDBACK_RATE: rateKv });
  for (let index = 0; index < 5; index += 1) {
    const response = await handleFeedbackRequest(
      requestFor(payload({ submission_id: uuid(210 + index) }), { cfIp: "203.0.113.7" }),
      env,
    );
    assert.equal(response.status, 201, `submission ${index + 1}`);
  }
  const limited = await handleFeedbackRequest(
    requestFor(payload({ submission_id: uuid(215) }), { cfIp: "203.0.113.7" }),
    env,
  );
  assert.equal(limited.status, 429);
  assert.equal((await responseJson(limited)).error.code, "feedback_rate_limited");
  const rateKeys = [...rateKv.values.keys()].filter((key) => key.includes(":rate:"));
  assert.equal(rateKeys.length, 5);
  assert.deepEqual(rateKeys.map((key) => key.slice(key.lastIndexOf(":") + 1)), ["1", "2", "3", "4", "5"]);
  assert.equal(rateKeys.some((key) => key.includes("203.0.113.7")), false);
  assert.equal([...rateKv.values.values()].some((value) => String(value).includes("203.0.113.7")), false);
});

test("fails closed when the rate namespace, dedicated secret, or Cloudflare IP is unavailable", async () => {
  const noStoreKv = new FakeKV();
  const noStore = await handleFeedbackRequest(
    requestFor(payload()),
    envFor(noStoreKv, { FEEDBACK_RATE: undefined }),
  );
  assert.equal(noStore.status, 503);
  assert.equal((await responseJson(noStore)).error.code, "feedback_rate_unavailable");
  assert.equal(noStoreKv.puts.length, 0);

  const noSecretKv = new FakeKV();
  const noSecret = await handleFeedbackRequest(
    requestFor(payload()),
    envFor(noSecretKv, { FEEDBACK_RATE_KEY: undefined }),
  );
  assert.equal(noSecret.status, 503);
  assert.equal((await responseJson(noSecret)).error.code, "feedback_rate_unavailable");
  assert.equal(noSecretKv.puts.length, 0);

  const noIpKv = new FakeKV();
  const noIp = await handleFeedbackRequest(
    requestFor(payload(), { cfIp: null }),
    envFor(noIpKv),
  );
  assert.equal(noIp.status, 503);
  assert.equal((await responseJson(noIp)).error.code, "feedback_rate_subject_unavailable");
  assert.equal(noIpKv.puts.length, 0);
});

test("receipt readback exposes state only", async () => {
  const kv = new FakeKV();
  const submit = await handleFeedbackRequest(requestFor(payload()), envFor(kv));
  const submitted = await responseJson(submit);
  const receipt = await handleFeedbackRequest(
    new Request(`https://yarrow-oracle.example${submitted.receipt.status_url}`),
    envFor(kv),
  );
  assert.equal(receipt.status, 200);
  const body = await responseJson(receipt);
  assert.deepEqual(Object.keys(body).sort(), ["feedback_id", "received_at", "state", "updated_at"]);
  assert.equal(JSON.stringify(body).includes("question_not_ready"), false);
  assert.equal(JSON.stringify(body).includes("flow"), false);

  const malformed = await handleFeedbackRequest(
    new Request("https://yarrow-oracle.example/api/feedback/receipt/%"),
    envFor(kv),
  );
  assert.equal(malformed.status, 404);
  assert.equal((await responseJson(malformed)).error.code, "feedback_not_found");
});

test("natural summary paginates and aggregates only enumerated metadata", async () => {
  const kv = new FakeKV({ pageSize: 1 });
  const cases = [
    payload({ submission_id: uuid(31), reason: "question_not_ready", surface: "web_r", locale: "en" }),
    payload({ submission_id: uuid(32), reason: "source_clarity", surface: "web_try", locale: "zh" }),
    payload({ submission_id: uuid(33), reason: "technical_failure", surface: "web_try", locale: "en", version: "constructor" }),
    payload({ submission_id: uuid(34), reason: "answer_helpful", stage: "after_reading", surface: "web_tarot", locale: "ja", version: "web-feedback-v2" }),
    payload({ submission_id: uuid(35), reason: "answer_not_relevant", stage: "after_reading", surface: "web_two_lenses", locale: "bilingual", version: "web-feedback-v2" }),
  ];
  for (const item of cases) {
    const response = await handleFeedbackRequest(requestFor(item), envFor(kv));
    assert.equal(response.status, 201);
  }

  const response = await handleFeedbackRequest(
    summaryRequest(),
    envFor(kv),
  );
  assert.equal(response.status, 200);
  const summary = await responseJson(response);
  assert.equal(summary.total_received, 5);
  assert.deepEqual(summary.by_category, { flow: 1, translation_or_source: 1, bug: 1, helpful: 1, answer_quality: 1 });
  assert.deepEqual(summary.by_surface, { web_r: 1, web_try: 2, web_tarot: 1, web_two_lenses: 1 });
  assert.deepEqual(summary.by_locale, { en: 2, zh: 1, ja: 1, bilingual: 1 });
  assert.equal(summary.by_version.constructor, 1);
  assert.equal(summary.qa_excluded, true);
  assert.equal(JSON.stringify(summary).includes("feedback_id"), false);
});

test("summary requires its configured read key", async () => {
  const kv = new FakeKV();
  const missing = await handleFeedbackRequest(
    new Request("https://yarrow-oracle.example/api/feedback/summary?days=1"),
    envFor(kv),
  );
  assert.equal(missing.status, 401);
  assert.equal((await responseJson(missing)).error.code, "feedback_summary_unauthorized");

  const wrong = await handleFeedbackRequest(summaryRequest(1, "wrong-key"), envFor(kv));
  assert.equal(wrong.status, 401);

  const unavailable = await handleFeedbackRequest(
    summaryRequest(),
    envFor(kv, { FEEDBACK_READ_KEY: undefined, HEALTH_READ_KEY: undefined }),
  );
  assert.equal(unavailable.status, 503);
  assert.equal((await responseJson(unavailable)).error.code, "feedback_summary_unavailable");
});

test("summary can reuse the existing health read key when no dedicated key is configured", async () => {
  const kv = new FakeKV();
  const response = await handleFeedbackRequest(
    summaryRequest(),
    envFor(kv, { FEEDBACK_READ_KEY: undefined, HEALTH_READ_KEY: FEEDBACK_READ_KEY }),
  );
  assert.equal(response.status, 200);
  assert.equal((await responseJson(response)).scope, "natural_only");
});

test("record and index use fixed absolute expirations that retries do not extend", async () => {
  const kv = new FakeKV();
  const env = envFor(kv);
  const first = await handleFeedbackRequest(requestFor(payload()), env);
  assert.equal(first.status, 201);
  assert.equal(kv.puts.length, 2);
  assert.equal(typeof kv.puts[0].options.expiration, "number");
  assert.equal(typeof kv.puts[1].options.expiration, "number");
  const expirations = kv.puts.map((put) => put.options.expiration);

  const retry = await handleFeedbackRequest(requestFor(payload()), env);
  assert.equal(retry.status, 200);
  assert.equal(kv.puts.length, 2, "confirmed index retries must not rewrite or extend TTL");
  assert.deepEqual(kv.puts.map((put) => put.options.expiration), expirations);
});

test("summary list failure is explicit instead of looking like zero feedback", async () => {
  const kv = new FakeKV();
  kv.failList = true;
  const response = await handleFeedbackRequest(
    summaryRequest(),
    envFor(kv),
  );
  assert.equal(response.status, 503);
  assert.equal((await responseJson(response)).error.code, "feedback_summary_failed");
});

test("allows every declared reason, surface, and locale", async () => {
  const reasons = [
    "question_not_ready",
    "next_step_unclear",
    "privacy_concern",
    "source_clarity",
    "expected_effort",
    "ai_tone_unhelpful",
    "technical_failure",
  ];
  const surfaces = ["web_r", "web_try", "web_home", "web_support"];
  const locales = ["en", "zh", "zh-Hant", "ja", "es", "fr", "de", "pt", "ko", "it", "ru", "ar", "hi", "id", "bilingual"];
  let index = 100;

  for (const reason of reasons) {
    const response = await handleFeedbackRequest(
      requestFor(payload({ submission_id: uuid(index++), reason })),
      envFor(new FakeKV()),
    );
    assert.equal(response.status, 201, reason);
  }
  for (const surface of surfaces) {
    const response = await handleFeedbackRequest(
      requestFor(payload({ submission_id: uuid(index++), surface })),
      envFor(new FakeKV()),
    );
    assert.equal(response.status, 201, surface);
  }
  for (const [surface, client] of [
    ["android_app_iching", "android_app"],
    ["ios_app_iching", "ios_app"],
    ["ios_app_tarot", "ios_app_tarot"],
  ]) {
    const response = await handleFeedbackRequest(
      requestFor(payload({ submission_id: uuid(index++), surface }), { origin: null, client }),
      envFor(new FakeKV()),
    );
    assert.equal(response.status, 201, surface);
  }
  for (const locale of locales) {
    const response = await handleFeedbackRequest(
      requestFor(payload({ submission_id: uuid(index++), locale })),
      envFor(new FakeKV()),
    );
    assert.equal(response.status, 201, locale);
  }
});

test("rejects foreign browser origins and allows canonical preflight", async () => {
  const kv = new FakeKV();
  const foreign = await handleFeedbackRequest(
    requestFor(payload(), { origin: "https://example.com" }),
    envFor(kv),
  );
  assert.equal(foreign.status, 403);
  assert.equal(kv.puts.length, 0);

  const preflight = await handleFeedbackRequest(
    new Request("https://yarrow-oracle.example/api/feedback", {
      method: "OPTIONS",
      headers: { Origin: "https://preview-123.yarrow.pages.dev" },
    }),
    envFor(kv),
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://preview-123.yarrow.pages.dev");
  assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /X-Yarrow-QA-Source/);
  assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /X-Yarrow-Client/);
});
