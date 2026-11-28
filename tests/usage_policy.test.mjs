import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const usageSource = readFileSync(new URL("../src/usage.ts", import.meta.url), "utf8");
const landingSource = readFileSync(new URL("../src/landing.ts", import.meta.url), "utf8");
const transpiled = ts.transpileModule(usageSource, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
  reportDiagnostics: true,
});

assert.deepEqual(
  transpiled.diagnostics ?? [],
  [],
  "src/usage.ts must transpile before its persistence policy is tested",
);

const usageModuleUrl = `data:text/javascript;base64,${Buffer.from(transpiled.outputText).toString("base64")}`;
const {
  buildReflectionPerformanceSummary,
  detectClientKind,
  entrySubjectScope,
  handleUsageRequest,
  isSourceEligibleForNaturalReport,
  reflectionLatencyBucket,
  shouldPersistUsage,
  trackUsage,
} = await import(usageModuleUrl);

const EMPTY_BUCKETS = {
  under_8s: 0,
  "8_to_15s": 0,
  "15_to_25s": 0,
  "25_to_40s": 0,
  "40_to_55s": 0,
  "55s_plus": 0,
};

function usageDay(buckets = {}, attempts = {}) {
  return {
    summary: {},
    reflectionLatencyBuckets: { ...EMPTY_BUCKETS, ...buckets },
    reflectionAttemptsByStatus: { ...attempts },
  };
}

test("persists eligible natural first-reading events", () => {
  assert.equal(shouldPersistUsage({ source: "web", action: "landing_view" }), true);
  assert.equal(
    shouldPersistUsage({
      source: "asia_en_source_first_h49_20260719",
      action: "try_click",
    }),
    true,
  );
  assert.equal(
    shouldPersistUsage({
      source: "fb_prepared_question",
      action: "ready_question_landing",
    }),
    true,
  );
  assert.equal(
    shouldPersistUsage({
      source: "fb_prepared_question",
      action: "question_edit_focus",
    }),
    true,
  );
  assert.equal(
    shouldPersistUsage({
      source: "fb_prepared_question",
      action: "question_edit_click",
    }),
    true,
  );
  assert.equal(
    shouldPersistUsage({
      source: "fb_prepared_question",
      action: "question_change",
    }),
    true,
  );
  assert.equal(
    shouldPersistUsage({ source: "app", action: "api_divine", status: "upstream_error" }),
    true,
  );
  assert.equal(
    shouldPersistUsage({ source: "android_app", action: "journal_save_success" }),
    true,
  );
  assert.equal(
    shouldPersistUsage({ source: "ios_app", action: "saved_reading_opened" }),
    true,
  );
});

test("public Worker privacy copy describes fixed product clients and separate MCP totals", () => {
  assert.match(landingSource, /Browser and native product surfaces use fixed client labels/);
  assert.match(landingSource, /external MCP integration activity stays in separate MCP totals/);
  assert.match(landingSource, /never enters natural-reading headlines/);
});

test("public Worker privacy copy covers fail-closed native structured feedback", () => {
  assert.match(landingSource, /Where offered by the installed version, the optional website and native-app feedback forms accept one fixed reason only/);
  assert.match(landingSource, /Native release clients are accepted only for their exact declared app surface/);
  assert.match(landingSource, /debug clients receive an explicit QA-excluded receipt before any feedback KV write/);
});

test("expands current ready-question compound events into stable logical counters", async () => {
  const eventNames = [
    "usage:v2:2026-07-23:event:fb_current:ready_question_landing:success:entry:subject_a:event_1",
    "usage:v2:2026-07-23:event:fb_current:question_edit_focus:success:entry:subject_a:event_2",
  ];
  const response = await handleUsageRequest(
    new Request("https://yarrow-oracle.example/api/usage?days=1"),
    {
      QUOTA: {
        async list() {
          return {
            keys: eventNames.map((name) => ({ name })),
            list_complete: true,
          };
        },
      },
    },
  );
  const body = await response.json();
  const day = body.days[0];

  assert.equal(day.by_action.landing_view, 1);
  assert.equal(day.by_action.ready_question_view, 1);
  assert.equal(day.by_action.question_edit_click, 1);
  assert.equal(day.by_action.try_focus_click, 1);
  assert.equal(day.by_action.ready_question_landing, undefined);
  assert.equal(day.by_action.question_edit_focus, undefined);
  assert.equal(day.unique_entries, 1);
});

test("keeps fixed mobile platforms separate without deriving extra identity", () => {
  const ios = new Request("https://worker.test/api/divine", {
    headers: { "X-Yarrow-Client": "ios_app" },
  });
  const android = new Request("https://worker.test/api/divine", {
    headers: { "X-Yarrow-Client": "android_app" },
  });

  assert.equal(detectClientKind(ios, "app"), "ios_app");
  assert.equal(detectClientKind(android, "app"), "android_app");
  assert.equal(
    detectClientKind(new Request("https://worker.test/api/divine"), "app"),
    "app",
  );
});

test("derives retention subject scopes on the server and keeps acquisition as the fallback", () => {
  assert.equal(entrySubjectScope("journal_save_success"), "journal_save");
  assert.equal(entrySubjectScope("saved_reading_opened"), "journal_return");
  assert.equal(entrySubjectScope("landing_view"), "entry");
  assert.equal(entrySubjectScope("unknown"), "entry");
});

test("reports save and return uniques without inflating entry or reader headlines", async () => {
  const eventNames = [
    "usage:v2:2026-07-23:event:web:landing_view:success:entry:entry_a:event_1",
    "usage:v2:2026-07-23:event:android_app:journal_save_success:success:journal_save:save_a:event_2",
    "usage:v2:2026-07-23:event:android_app:journal_save_success:success:journal_save:save_a:event_3",
    "usage:v2:2026-07-23:event:android_app:saved_reading_opened:success:journal_return:return_a:event_4",
  ];
  const response = await handleUsageRequest(
    new Request("https://yarrow-oracle.example/api/usage?days=1"),
    {
      QUOTA: {
        async list() {
          return {
            keys: eventNames.map((name) => ({ name })),
            list_complete: true,
          };
        },
      },
    },
  );
  const body = await response.json();
  const day = body.days[0];

  assert.equal(day.details["android_app.journal_save_success.success"], 2);
  assert.equal(day.details["android_app.saved_reading_opened.success"], 1);
  assert.equal(day.by_action.unique_journal_save, 1);
  assert.equal(day.by_action.unique_journal_return, 1);
  assert.equal(day.entry_events, 1);
  assert.equal(day.unique_entries, 1);
  assert.equal(day.real_readings, 0);
  assert.equal(day.unique_readers, 0);
  assert.match(body.tracking_scope, /cannot increment headline unique_entries or unique_readers/);
});

test("drops every declared QA and smoke source before KV persistence", () => {
  for (const source of [
    "codex_visual_check",
    "health_first_reading",
    "product_live_funnel_audit_20260725",
    "product_qa_carousel_20260718",
    "product_qa_ios_debug",
    "product_qa_android_debug",
    "qa_brand_lock",
    "smoke_first_reading_retry",
    "product-live-event-order",
    "product-qa-browser",
    "codex-browser",
    "health-browser",
    "qa-browser",
    "smoke-browser",
    "Product QA mixed case",
  ]) {
    assert.equal(
      shouldPersistUsage({ source, action: "reading_success" }),
      false,
      `${source} must not persist`,
    );
  }
  assert.equal(
    shouldPersistUsage({
      source: "product_qa_android_debug",
      action: "journal_save_success",
    }),
    false,
  );
  assert.equal(
    shouldPersistUsage({
      source: "product_qa_ios_debug",
      action: "saved_reading_opened",
    }),
    false,
  );
  assert.equal(
    shouldPersistUsage({
      source: "facebook_yar062_header_contract",
      action: "landing_view",
    }),
    false,
  );
});

test("drops Worker cron and probe actions while keeping MCP readings separable", () => {
  assert.equal(
    shouldPersistUsage({ source: "worker_cron", action: "api_divine" }),
    false,
  );
  assert.equal(
    shouldPersistUsage({ source: "web", action: "health_divine" }),
    false,
  );
  assert.equal(
    shouldPersistUsage({ source: "web", action: "server_card" }),
    false,
  );
  assert.equal(
    shouldPersistUsage({ source: "mcp", action: "mcp_probe" }),
    false,
  );
  assert.equal(
    shouldPersistUsage({ source: "mcp", action: "mcp_tool_divine" }),
    true,
  );
  assert.equal(
    shouldPersistUsage({ source: "mcp", action: "mcp_tool_tarot_reading" }),
    true,
  );
});

test("opens native feature reporting only after a verified full UTC day", async () => {
  for (const source of ["android_app_tarot", "android_app_two_lenses"]) {
    assert.equal(isSourceEligibleForNaturalReport(source, "2026-08-07"), false);
    assert.equal(isSourceEligibleForNaturalReport(source, "2026-08-08"), true);
  }
  for (const source of ["ios_app_tarot", "ios_app_two_lenses"]) {
    assert.equal(isSourceEligibleForNaturalReport(source, "2026-08-07"), false);
    assert.equal(isSourceEligibleForNaturalReport(source, "2026-08-08"), false);
  }
  assert.equal(isSourceEligibleForNaturalReport("android_app", "2026-08-07"), true);
  assert.equal(isSourceEligibleForNaturalReport("two_lenses_web", "2026-08-07"), true);

  const currentUtcDay = new Date().toISOString().slice(0, 10);
  const eventNames = [
    `usage:v2:${currentUtcDay}:event:ios_app_two_lenses:two_lenses_start:success:entry:subject_prepublic:event_1`,
    `usage:v2:${currentUtcDay}:event:ios_app_two_lenses:two_lenses_failed:success:entry:subject_prepublic:event_2`,
    `usage:v2:${currentUtcDay}:event:ios_app_tarot:landing_view:success:entry:subject_tarot:event_3`,
    `usage:v2:${currentUtcDay}:event:web:landing_view:success:entry:subject_natural:event_4`,
  ];
  const response = await handleUsageRequest(
    new Request("https://yarrow-oracle.example/api/usage?days=1"),
    {
      QUOTA: {
        async list() {
          return {
            keys: eventNames.map((name) => ({ name })),
            list_complete: true,
          };
        },
      },
    },
  );
  const body = await response.json();
  const day = body.days[0];

  assert.equal(day.details["ios_app_two_lenses.two_lenses_start.success"], undefined);
  assert.equal(day.details["ios_app_two_lenses.two_lenses_failed.success"], undefined);
  assert.equal(day.details["ios_app_tarot.landing_view.success"], undefined);
  assert.equal(day.details["web.landing_view.success"], 1);
  assert.equal(day.unique_entries, 1);
  assert.equal(
    body.native_feature_source_gates.start_utc_day.android_app_two_lenses,
    "2026-08-08",
  );
  assert.equal(body.native_feature_source_gates.start_utc_day.ios_app_two_lenses, null);
  assert.match(body.tracking_scope, /first full UTC reporting day/);
});

test("fails closed for unknown actions and statuses", () => {
  assert.equal(
    shouldPersistUsage({ source: "web", action: "unregistered_action" }),
    false,
  );
  assert.equal(
    shouldPersistUsage({ source: "web", action: "reading_success", status: "preview" }),
    false,
  );
});

test("deduplicates daily unique subjects across acquisition sources", async () => {
  const eventNames = [
    "usage:v2:2026-07-23:event:source_a:landing_view:success:entry:subject_a:event_1",
    "usage:v2:2026-07-23:event:source_b:try_click:success:entry:subject_a:event_2",
    "usage:v2:2026-07-23:event:source_b:landing_view:success:entry:subject_b:event_3",
    "usage:v2:2026-07-23:event:homepage_web:mcp_tool_divine:success:divine:reader_a:latency_under_8s:event_4",
    "usage:v2:2026-07-23:event:try_web:mcp_tool_divine:success:divine:reader_a:latency_under_8s:event_5",
  ];
  const response = await handleUsageRequest(
    new Request("https://yarrow-oracle.example/api/usage?days=1"),
    {
      QUOTA: {
        async list() {
          return {
            keys: eventNames.map((name) => ({ name })),
            list_complete: true,
          };
        },
      },
    },
  );
  const body = await response.json();
  const day = body.days[0];

  assert.equal(day.unique_entries, 2);
  assert.equal(day.unique_readers, 1);
  assert.equal(day.by_action.unique_entry, 3);
  assert.equal(day.by_action.unique_divine, 2);
  assert.match(body.tracking_scope, /across natural product sources/);
});

test("separates natural product readings from fallback and external MCP integrations", async () => {
  const eventNames = [
    "usage:v2:2026-08-07:event:mcp:mcp_tool_two_lenses:success:divine:mcp_reader:latency_15_to_25s:event_1",
    "usage:v2:2026-08-07:event:claude:mcp_tool_divine:success:divine:claude_reader:latency_under_8s:event_2",
    "usage:v2:2026-08-07:event:two_lenses_web:mcp_tool_two_lenses:success:divine:web_reader:latency_25_to_40s:event_3",
    "usage:v2:2026-08-07:event:tarot_web:mcp_tool_tarot_reading:success:divine:tarot_reader:latency_8_to_15s:event_4",
    "usage:v2:2026-08-07:event:android_app:api_divine:success:divine:app_reader:latency_under_8s:event_5",
  ];
  const response = await handleUsageRequest(
    new Request("https://yarrow-oracle.example/api/usage?days=1"),
    {
      QUOTA: {
        async list() {
          return {
            keys: eventNames.map((name) => ({ name })),
            list_complete: true,
          };
        },
      },
    },
  );
  const body = await response.json();
  const day = body.days[0];

  assert.equal(day.real_readings, 3);
  assert.equal(day.unique_readers, 3);
  assert.equal(day.mcp_readings, 2);
  assert.equal(day.unique_mcp_readers, 2);
  assert.equal(body.reflection_performance.sample_count, 3);
  assert.equal(body.reflection_performance.attempt_count, 3);
  assert.equal(body.mcp_reflection_performance.sample_count, 2);
  assert.equal(body.mcp_reflection_performance.attempt_count, 2);
  assert.match(body.reflection_performance.scope, /natural product reflections/);
  assert.match(body.mcp_reflection_performance.scope, /external MCP integration reflections/);
  assert.match(body.tracking_scope, /Historical source=mcp events remain in that separate MCP class/);
});

test("report-time filtering removes legacy operational keys before any counter or unique is derived", async () => {
  const eventNames = [
    "usage:v2:2026-07-23:event:product-live-old-probe:ready_question_landing:success:entry:subject_probe:event_1",
    "usage:v2:2026-07-23:event:fb_natural:landing_view:success:entry:subject_natural:event_2",
    "usage:v2:2026-07-23:event:facebook_yar062_header_contract:two_lenses_failed:success:entry:subject_qa:event_3",
  ];
  const response = await handleUsageRequest(
    new Request("https://yarrow-oracle.example/api/usage?days=1"),
    {
      QUOTA: {
        async list() {
          return {
            keys: eventNames.map((name) => ({ name })),
            list_complete: true,
          };
        },
      },
    },
  );
  const body = await response.json();
  const day = body.days[0];

  assert.equal(day.details["product-live-old-probe.landing_view.success"], undefined);
  assert.equal(day.details["product-live-old-probe.ready_question_view.success"], undefined);
  assert.equal(day.details["product-live-old-probe.unique_entry.success"], undefined);
  assert.equal(day.details["facebook_yar062_header_contract.two_lenses_failed.success"], undefined);
  assert.equal(day.details["facebook_yar062_header_contract.unique_entry.success"], undefined);
  assert.equal(day.details["fb_natural.landing_view.success"], 1);
  assert.equal(day.details["fb_natural.unique_entry.success"], 1);
  assert.equal(day.unique_entries, 1);
});

test("maps reflection latency only into the declared coarse boundary buckets", () => {
  const cases = [
    [undefined, undefined],
    [Number.NaN, undefined],
    [-1, undefined],
    [0, "under_8s"],
    [7_999, "under_8s"],
    [8_000, "8_to_15s"],
    [14_999, "8_to_15s"],
    [15_000, "15_to_25s"],
    [24_999, "15_to_25s"],
    [25_000, "25_to_40s"],
    [39_999, "25_to_40s"],
    [40_000, "40_to_55s"],
    [54_999, "40_to_55s"],
    [55_000, "55s_plus"],
  ];
  for (const [latencyMs, expected] of cases) {
    assert.equal(reflectionLatencyBucket(latencyMs), expected, String(latencyMs));
  }
});

test("hides latency distribution and rates below 20 successful timed samples", () => {
  const summary = buildReflectionPerformanceSummary([
    usageDay({ under_8s: 19 }, { success: 19, upstream_error: 1 }),
  ]);

  assert.equal(summary.sample_count, 19);
  assert.equal(summary.attempt_count, 20);
  assert.equal(summary.publishable, false);
  assert.equal(summary.buckets, null);
  assert.equal(summary.p50_bucket, null);
  assert.equal(summary.p50_upper_bound_ms, null);
  assert.equal(summary.p95_bucket, null);
  assert.equal(summary.p95_upper_bound_ms, null);
  assert.equal(summary.completion_rate, null);
  assert.equal(summary.upstream_error_rate, null);
  assert.equal(summary.other_error_rate, null);
});

test("publishes only coarse p50/p95 upper bounds and uses all attempts as the rate denominator", () => {
  const summary = buildReflectionPerformanceSummary([
    usageDay(
      {
        under_8s: 10,
        "8_to_15s": 8,
        "15_to_25s": 1,
        "25_to_40s": 1,
      },
      { success: 20, upstream_error: 4, error: 1 },
    ),
  ]);

  assert.equal(summary.sample_count, 20);
  assert.equal(summary.attempt_count, 25);
  assert.equal(summary.publishable, true);
  assert.deepEqual(summary.buckets, {
    under_8s: 10,
    "8_to_15s": 8,
    "15_to_25s": 1,
    "25_to_40s": 1,
    "40_to_55s": 0,
    "55s_plus": 0,
  });
  assert.equal(summary.p50_bucket, "under_8s");
  assert.equal(summary.p50_upper_bound_ms, 8_000);
  assert.equal(summary.p95_bucket, "15_to_25s");
  assert.equal(summary.p95_upper_bound_ms, 25_000);
  assert.equal(summary.completion_rate, 20 / 25);
  assert.equal(summary.upstream_error_rate, 4 / 25);
  assert.equal(summary.other_error_rate, 1 / 25);
});

test("operational QA is rejected before scheduling or writing usage KV", () => {
  let waitUntilCalls = 0;
  let putCalls = 0;
  trackUsage(
    { PROXY_KEY: "test-only", QUOTA: { put: async () => { putCalls += 1; } } },
    { waitUntil() { waitUntilCalls += 1; } },
    {
      source: "codex_perf_zero_persist_20260720",
      action: "api_divine",
      status: "success",
      latencyMs: 17_277,
      subject: { scope: "divine", id: "private-test-id" },
    },
  );

  assert.equal(waitUntilCalls, 0);
  assert.equal(putCalls, 0);
});

test("one natural successful reflection schedules exactly one coarse usage event write", async () => {
  const puts = [];
  const pending = [];
  trackUsage(
    {
      PROXY_KEY: "test-only",
      QUOTA: {
        async put(key, value) {
          puts.push({ key, value });
        },
      },
    },
    { waitUntil(promise) { pending.push(Promise.resolve(promise)); } },
    {
      source: "web",
      action: "api_divine",
      status: "success",
      latencyMs: 17_277,
      subject: { scope: "divine", id: "opaque-test-id" },
    },
  );
  await Promise.all(pending);

  assert.equal(puts.length, 1);
  assert.match(puts[0].key, /^usage:v2:/);
  assert.match(puts[0].key, /:latency_15_to_25s:/);
  assert.equal(puts[0].key.includes("17277"), false);
  assert.equal(puts[0].key.includes("opaque-test-id"), false);
});
