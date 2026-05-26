export const LANDING_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="apple-itunes-app" content="app-id=6773156209">
<title>Yarrow — I-Ching Oracle</title>
<meta name="description" content="An offline-first I-Ching reference and journaling app with classical sources from 杨天才's 周易, 朱熹's 周易本义, and 断易天机. iOS, $4.99.">
<meta property="og:title" content="Yarrow — I-Ching Oracle">
<meta property="og:description" content="The Book of Changes as a quiet companion. Cast hexagrams, read the classics, ask Claude for reflection. Offline-first, no tracking.">
<meta property="og:type" content="website">
<meta property="og:url" content="https://yarrow-oracle.workers.dev/">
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
  <h1>Yarrow</h1>
  <p class="tag">An I-Ching oracle, quietly. Offline-first. No tracking.</p>
  <a class="cta" href="https://apps.apple.com/app/id6773156209">Download on the App Store</a>
</header>

<section>
  <h2>What it is</h2>
  <div class="card">
    <p>A reference and reflection tool for the Book of Changes. Cast a hexagram with three coins, look up the classical sources, and — when you want a sounding board — ask Claude for an interpretation grounded in those sources. No analytics, no account, the device ID stays on your phone.</p>
  </div>
</section>

<section>
  <h2>What's inside</h2>
  <div class="row">
    <div class="card">
      <h3>Classical sources</h3>
      <p>杨天才《周易》, 朱熹《周易本义》, 断易天机, and 白话题解. English + Chinese.</p>
    </div>
    <div class="card">
      <h3>Coins / yarrow / random</h3>
      <p>Three casting methods. Coin toss is the default; yarrow-stalk probabilities are available for the traditionalist.</p>
    </div>
    <div class="card">
      <h3>AI reading, edged</h3>
      <p>Claude reads the sources for you, in the voice of Wilhelm/Baynes. Bounded: no fortune-telling, no medical/legal/financial advice.</p>
    </div>
    <div class="card">
      <h3>Offline-first</h3>
      <p>The 64 hexagrams + their classical commentary ship in the app. Plane mode is fine. Only the AI reading needs network.</p>
    </div>
  </div>
</section>

<section>
  <h2>For agents (MCP)</h2>
  <div class="card">
    <p>The same oracle is exposed as an MCP server. Any agent can cast a hexagram, look up the sources, or get a full reading. Anonymous, 30 readings/day per device or IP.</p>
    <pre><code>{
  "mcpServers": {
    "yarrow": {
      "url": "https://yarrow-oracle.workers.dev/mcp"
    }
  }
}</code></pre>
    <p style="margin-top:12px">Tools: <code>cast_hexagram</code>, <code>lookup_hexagram</code>, <code>divine</code>. Probe with <code>GET /mcp</code>.</p>
  </div>
</section>

<footer>
  <p>© 2026 zhengkun shao · <a href="https://apps.apple.com/app/id6773156209">App Store</a> · <a href="/mcp">MCP endpoint</a></p>
  <p style="margin-top:8px;font-size:12px">For reflection and entertainment. Not a substitute for professional advice.</p>
</footer>

</div>
</body>
</html>
`;
