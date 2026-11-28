export const LANDING_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="apple-itunes-app" content="app-id=6773156209">
<title>Contivo Oracle — Ask the I Ching. See your next step.</title>
<meta name="description" content="Sources first. Reflection, not prediction. Ask the I Ching, see your next step, and keep classical sources visible before any optional AI reflection.">
<meta property="og:title" content="Contivo Oracle — Ask the I Ching. See your next step.">
<meta property="og:description" content="Sources first. Reflection, not prediction. Classical sources and journal work offline; AI reflection is optional.">
<meta property="og:type" content="website">
<meta property="og:url" content="https://contivo-oracle.supersubject.ai/">
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans", sans-serif;
    line-height: 1.6;
    color: #1f1c19;
    background: #faf6f1;
  }
  @media (prefers-color-scheme: dark) {
    body { color: #ece6dd; background: #15140f; }
    .card { background: #1f1d18 !important; border-color: #2a2722 !important; }
  }
  .wrap { max-width: 720px; margin: 0 auto; padding: 48px 24px; }
  header { text-align: center; margin-bottom: 48px; }
  .glyph { font-size: 64px; line-height: 1; margin-bottom: 8px; }
  h1 { font-size: 34px; margin: 0 0 8px; font-weight: 600; letter-spacing: -0.01em; }
  .tag { color: #8a7f72; font-size: 16px; margin: 0; }
  .cta {
    display: inline-block;
    margin-top: 24px;
    padding: 12px 28px;
    background: #1f1c19;
    color: #faf6f1;
    text-decoration: none;
    border-radius: 12px;
    font-weight: 500;
  }
  @media (prefers-color-scheme: dark) {
    .cta { background: #ece6dd; color: #15140f; }
  }
  .try {
    margin: 40px 0;
    padding: 24px;
    background: #fff;
    border: 1px solid #ece6dd;
    border-radius: 12px;
  }
  @media (prefers-color-scheme: dark) {
    .try { background: #1f1d18; border-color: #2a2722; }
  }
  .try label {
    display: block;
    font-size: 13px;
    color: #8a7f72;
    margin-bottom: 8px;
  }
  .try textarea {
    width: 100%;
    min-height: 104px;
    resize: vertical;
    padding: 12px 14px;
    border: 1px solid #d9d0c4;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    font: inherit;
  }
  .try-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    margin-top: 12px;
  }
  .try select,
  .try button {
    height: 42px;
    border-radius: 8px;
    border: 1px solid #d9d0c4;
    background: transparent;
    color: inherit;
    font: inherit;
  }
  .try select { padding: 0 10px; }
  .try button {
    padding: 0 16px;
    background: #1f1c19;
    color: #faf6f1;
    border-color: #1f1c19;
    cursor: pointer;
    font-weight: 600;
  }
  .try button:disabled { opacity: 0.55; cursor: default; }
  @media (prefers-color-scheme: dark) {
    .try textarea,
    .try select { border-color: #3a342c; }
    .try button { background: #ece6dd; color: #15140f; border-color: #ece6dd; }
  }
  .try-status { min-height: 24px; margin: 12px 0 0; color: #8a7f72; font-size: 14px; }
  .try-result {
    display: none;
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid #ece6dd;
    white-space: pre-wrap;
    font-size: 15px;
  }
  section { margin: 32px 0; }
  h2 { font-size: 20px; margin: 0 0 12px; font-weight: 600; }
  .card {
    padding: 20px 24px;
    background: #fff;
    border: 1px solid #ece6dd;
    border-radius: 16px;
    margin-bottom: 12px;
  }
  .card h3 { margin: 0 0 8px; font-size: 16px; font-weight: 600; }
  .card p { margin: 0; color: #5b5448; }
  @media (prefers-color-scheme: dark) {
    .card p { color: #a89e8d; }
  }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  @media (max-width: 540px) { .row { grid-template-columns: 1fr; } }
  footer {
    margin-top: 64px;
    padding-top: 24px;
    border-top: 1px solid #ece6dd;
    color: #8a7f72;
    font-size: 14px;
    text-align: center;
  }
  @media (prefers-color-scheme: dark) {
    footer { border-color: #2a2722; }
  }
  footer a { color: inherit; }
  code {
    font-family: ui-monospace, "SF Mono", Menlo, monospace;
    font-size: 13px;
    background: rgba(0,0,0,0.04);
    padding: 1px 6px;
    border-radius: 4px;
  }
  @media (prefers-color-scheme: dark) {
    code { background: rgba(255,255,255,0.06); }
  }
  pre {
    background: rgba(0,0,0,0.04);
    padding: 12px 16px;
    border-radius: 8px;
    overflow-x: auto;
    font-size: 13px;
  }
  @media (prefers-color-scheme: dark) {
    pre { background: rgba(255,255,255,0.04); }
  }
</style>
</head>
<body>
<div class="wrap">

<header>
  <div class="glyph">䷀</div>
  <h1>Contivo Oracle</h1>
  <p class="tag"><strong>Contivo 占卜师 · 蓍草易经与塔罗</strong><br>Ask the I Ching. See your next step. Sources first. Reflection, not prediction.</p>
  <a class="cta" href="https://apps.apple.com/app/id6773156209">Download on the App Store</a>
</header>

<section class="try" aria-labelledby="try-title">
  <h2 id="try-title">Try a reading</h2>
  <form id="try-form">
    <label for="try-question">Ask a real question. Contivo Oracle will cast a hexagram, show the classical sources, and offer a reflection.</label>
    <textarea id="try-question" name="question" maxlength="500" required placeholder="What should I pay attention to as I make this decision?"></textarea>
    <div class="try-controls">
      <select id="try-locale" name="locale" aria-label="Reading language">
        <option value="en">English</option>
        <option value="zh">中文</option>
        <option value="bilingual">Bilingual</option>
      </select>
      <button id="try-submit" type="submit">Cast now</button>
    </div>
    <p id="try-status" class="try-status"></p>
    <div id="try-result" class="try-result"></div>
  </form>
</section>

<section>
  <h2>What it is</h2>
  <div class="card">
    <p>A reference and reflection tool for the Book of Changes. Cast a hexagram, read the local classical sources and Yilin changing-hexagram note, keep a private journal, and — when you want a sounding board — request an interpretation grounded in those sources. No account; short-lived aggregate counters only for reference-page visits, guide visits, entry choices, successful local Journal saves, saved-reading opens, and AI reading attempts. Journal counters contain no question, cast, reading, note, record ID, locale, campaign, or app version. No question text or raw device IDs are stored in usage metrics. Daily unique-entry and unique-reader headline totals deduplicate the same salted daily identifier hash across all acquisition sources; Journal save/open hashes use separate scopes and cannot increase those headline totals. The daily AI-reflection quota increments only after a complete response; timeouts, provider errors, incomplete responses, and client cancellations do not consume it. A successful non-automated reflection may add one coarse completion-time bucket to the same event record; exact elapsed time is never persisted, and aggregate latency or error-rate results stay hidden until at least 20 eligible samples exist. Privacy-safe operational timing logs contain only route, locale, model, character counts, elapsed milliseconds, and success or error status — never question text, reading text, device IDs, IP addresses, or request bodies — and cannot be joined to a person or usage event. Where offered by the installed version, the optional website and native-app feedback forms accept one fixed reason only: no free text, question, reading, journal text, email, device ID, URL, or campaign reference. Native release clients are accepted only for their exact declared app surface; debug clients receive an explicit QA-excluded receipt before any feedback KV write. Confirmed natural feedback records expire within 180 days; aggregate enumerated indexes expire within 35 days. A daily keyed network token supports a best-effort five-submit abuse limit, stores no raw IP, is not joined to feedback, and expires within 36 hours. Automated Codex QA, live product audits marked with <code>product_live_*</code>, product QA sources marked with <code>product_qa_*</code> or <code>qa_*</code>, explicit <code>smoke_*</code> tests, Worker cron, and health-check traffic are excluded before persistence. Native feature sources remain excluded from natural reports until the matching store version is publicly verified; reporting begins on the first full UTC day afterward so same-day pre-public tests cannot re-enter totals, while raw pre-public keys simply expire. Browser and native product surfaces use fixed client labels for reading requests through the MCP-compatible endpoint; fallback, unknown, and external MCP integration activity stays in separate MCP totals and never enters natural-reading headlines.</p>
  </div>
</section>

<section>
  <h2>What's inside</h2>
  <div class="row">
    <div class="card">
      <h3>Classical sources</h3>
      <p>杨天才《周易》, 朱熹《周易本义》, 断易天机, 焦氏易林, and 白话题解. English + Chinese where available.</p>
    </div>
    <div class="card">
      <h3>Coins / yarrow / random</h3>
      <p>Three casting methods. Coin toss is the default; yarrow-stalk probabilities are available for the traditionalist.</p>
    </div>
    <div class="card">
      <h3>AI reflection, source-grounded</h3>
      <p>The optional reflection follows the classical sources, in the voice of Wilhelm/Baynes. Bounded: no fortune-telling, no medical/legal/financial advice.</p>
    </div>
    <div class="card">
      <h3>Offline-first</h3>
      <p>The 64 hexagrams, trigram metadata, classical commentary, Yilin notes, and journal ship in the app. Plane mode is fine. Only the AI reading needs network.</p>
    </div>
  </div>
</section>

<section>
  <h2>Copy-paste prompt (fastest way in)</h2>
  <div class="card">
    <p>You do not need to know what MCP is. Copy the block below, paste it into your own AI tool (Claude / Cursor / Codex / Kimi / ChatGPT / Zhipu), and it will call this service and explain the answer to you.</p>
    <p style="margin-top:12px"><button id="copy-prompt" type="button">Copy the prompt</button></p>
    <pre id="prompt-box"><code>loading…</code></pre>
  </div>
</section>

<section>
  <h2>For agents (MCP)</h2>
  <div class="card">
    <p>The same source-first I-Ching reflection flow is exposed as an MCP server. Any agent can cast a hexagram, look up the sources, or request a full reflection. The <code>divine</code> tool name and oracle/divination keywords remain for client compatibility. Anonymous, 30 readings/day per device or IP.</p>
    <pre><code>{
  "mcpServers": {
    "contivo-oracle": {
      "url": "https://contivo-oracle.supersubject.ai/mcp"
    }
  }
}</code></pre>
    <p style="margin-top:12px">Tools: <code>cast_hexagram</code>, <code>lookup_hexagram</code>, <code>lookup_yilin</code>, <code>divine</code>. Probe with <code>GET /mcp</code>.</p>
  </div>
</section>

<footer>
  <p>© 2026 zhengkun shao · <a href="https://apps.apple.com/app/id6773156209">App Store</a> · <a href="/mcp">MCP endpoint</a> · <a href="https://yarrow.pages.dev/privacy">Privacy</a></p>
  <p style="margin-top:8px;font-size:12px">For reflection and entertainment. Not a substitute for professional advice.</p>
</footer>

</div>
<script>
(function () {
  var form = document.getElementById("try-form");
  var question = document.getElementById("try-question");
  var locale = document.getElementById("try-locale");
  var submit = document.getElementById("try-submit");
  var status = document.getElementById("try-status");
  var result = document.getElementById("try-result");
  var storageKey = "yarrow_browser_device_id";

  function deviceId() {
    try {
      var existing = localStorage.getItem(storageKey);
      if (existing) return existing;
      var value = "web-" + crypto.randomUUID();
      localStorage.setItem(storageKey, value);
      return value;
    } catch (_) {
      return "web-anonymous";
    }
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    var q = question.value.trim();
    if (!q) return;
    submit.disabled = true;
    status.textContent = "Casting...";
    result.style.display = "none";
    result.textContent = "";
    try {
      var response = await fetch("/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Yarrow-Client": "web"
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: Date.now(),
          method: "tools/call",
          params: {
            name: "divine",
            arguments: {
              question: q,
              locale: locale.value,
              method: "coins",
              device_id: deviceId()
            }
          }
        })
      });
      var envelope = await response.json();
      var text = envelope && envelope.result && envelope.result.content && envelope.result.content[0] && envelope.result.content[0].text;
      if (!response.ok || envelope.error) throw new Error((envelope.error && envelope.error.message) || "The reading failed.");
      var payload = JSON.parse(text || "{}");
      if (payload.isError) throw new Error(payload.content && payload.content[0] && payload.content[0].text || "The reading failed.");
      var title = payload.hexagram ? "Hexagram " + payload.hexagram.num + " " + payload.hexagram.name + " " + payload.hexagram.unicode : "Reading";
      result.textContent = title + "\\n\\n" + (payload.reading || text || "");
      result.style.display = "block";
      status.textContent = "Complete. No question text is stored in usage metrics.";
    } catch (error) {
      status.textContent = error && error.message ? error.message : "The reading failed. Please try again.";
    } finally {
      submit.disabled = false;
    }
  });
})();

  (function () {
    var box = document.getElementById("prompt-box");
    var btn = document.getElementById("copy-prompt");
    fetch("/prompt")
      .then(function (r) { return r.json(); })
      .then(function (j) { box.textContent = j.prompt; })
      .catch(function () { box.textContent = "Fetch failed: open /prompt directly."; });
    if (btn) {
      btn.addEventListener("click", function () {
        var text = box.textContent || "";
        var done = function () {
          btn.textContent = "Copied";
          setTimeout(function () { btn.textContent = "Copy the prompt"; }, 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () { btn.textContent = "Copy failed, select manually"; });
        } else {
          var ta = document.createElement("textarea");
          ta.value = text; document.body.appendChild(ta); ta.select();
          try { document.execCommand("copy"); done(); } catch (e) { btn.textContent = "Copy failed, select manually"; }
          ta.remove();
        }
      });
    }
  })();
</script>
</body>
</html>
`;
