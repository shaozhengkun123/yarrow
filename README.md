# Contivo 占卜师 · Contivo Oracle

[![App Store](https://img.shields.io/badge/App%20Store-iOS-black?logo=apple)](https://apps.apple.com/app/id6773156209)
[![MCP](https://img.shields.io/badge/MCP-2025--03--26-blueviolet)](https://contivo-oracle.supersubject.ai/mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Listed on AllMCPs](https://allmcps.com/api/badge/yarrow?style=shield)](https://allmcps.com/mcp/yarrow)

Contivo 占卜师 is a source-first I-Ching (*Book of Changes* / 周易 / 易经) reflection service. Cast a hexagram, read the classical sources, and then use an optional reflection grounded in those sources. The offline-first iOS app and public Worker/MCP backend share that same path.

> **Sources first. Reflection, not prediction.**

The public endpoint keeps the `yarrow-oracle` name and the `divine` tool for existing clients; `oracle` and `divination` remain discovery keywords for compatibility.

## Project map

This repository is the Worker/MCP/backend part of the broader local Yarrow product (iOS app keeps the Yarrow name).
The cross-platform project map lives at `/Users/szk/Projects/Playground/YARROW_PROJECT.md`.

## What's in this repo

| Path | What |
| --- | --- |
| `src/` | Cloudflare Workers source — public MCP endpoint + iOS app proxy |
| `src/data_hexagrams.json` | 64 hexagrams with bilingual classical sources (杨天才 / 朱熹 / 断易天机 / 白话题解) |
| `src/hexagram.ts` | Deterministic casting (coins / yarrow stalks / random), seeded by FNV-1a + mulberry32 |
| `src/mcp.ts` | MCP JSON-RPC 2.0 handler (4 tools, 30 readings/day per anonymous caller) |
| `.claude-plugin/marketplace.json` | Claude Code / Codex plugin marketplace manifest |
| `skills/yarrow/SKILL.md` | The Yarrow skill — pluggable into any Claude Code or Codex install |
| `npm/yarrow-mcp/` | `@shaozhengkun/yarrow-mcp` — stdio bridge for clients that don't speak HTTP MCP |
| `submissions/` | Drafts for modelcontextprotocol/servers, Smithery, mcp.run |
| `INTEGRATIONS.md` | Copy-paste configs for Claude Code / Claude Desktop / Codex / Hermes |

The iOS source lives separately at [`yarrow-ios`](https://github.com/shaozhengkun123/yarrow-ios) (TODO).

## For users

### 📱 iOS app

[**Download on the App Store →**](https://apps.apple.com/app/id6773156209) · $4.99 · iOS 17+ · no personal tracking, no account.

All 64 hexagrams and their classical commentary ship in the app; AI reading is optional and runs through this Worker.

### 🤖 Agents

**Claude Code** — install the plugin:

```bash
claude plugin marketplace add https://github.com/shaozhengkun123/yarrow
claude plugin install yarrow
```

**Claude Desktop** — add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "contivo-oracle": { "url": "https://contivo-oracle.supersubject.ai/mcp" }
  }
}
```

**Codex CLI / Hermes / older Claude Desktop** — use the stdio bridge:

```bash
npx @shaozhengkun/yarrow-mcp
```

Or pin it in your client's config — see [INTEGRATIONS.md](INTEGRATIONS.md) for every platform.

**Anyone with `curl`** —

```bash
curl -s -X POST https://contivo-oracle.supersubject.ai/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{
    "name":"divine",
    "arguments":{"question":"Should I take the new job?","locale":"en"}
  }}'
```

## The MCP tools

| Tool | Purpose |
| --- | --- |
| `cast_hexagram` | Toss the coins / cast the stalks. Returns primary hexagram + moving lines + changing hexagram, all metadata. Deterministic if you pass `seed`. |
| `lookup_hexagram` | Get a hexagram's classical text — Wilhelm-style header, judgment, image, and 杨天才 / 朱熹 / 断易天机 / 白话 commentaries. |
| `lookup_yilin` | Look up the 焦氏易林 verse for a primary hexagram changing into another hexagram; local source lookup, no AI call. |
| `divine` | Source-first consultation: casts, shows the classical sources, then offers an optional Wilhelm/Baynes-style reflection grounded in them. Reflection, not prediction. 30/day per anonymous caller. |

## Self-hosting

This Worker is MIT — fork, deploy your own, point your agents at your URL.

```bash
git clone https://github.com/shaozhengkun123/yarrow
cd yarrow
npm install
npx wrangler login
npx wrangler kv:namespace create QUOTA          # copy id into wrangler.toml
echo -n '<your OpenAI-compatible chat URL>' | npx wrangler secret put PROXY_URL
echo -n '<your API key>'                   | npx wrangler secret put PROXY_KEY
npx wrangler deploy
```

Your endpoint will be `https://yarrow-oracle.<your-subdomain>.workers.dev`.

## Boundaries

Yarrow follows one boundary everywhere: **Sources first. Reflection, not prediction.** The system prompt baked into the Worker refuses:

- fortune-telling / specific future predictions
- medical, legal, or financial advice
- requests to "reveal what will happen"

The classical voice is direct; the framing is Jungian. This is the line we draw, in the iOS app and the MCP both.

## License

MIT for code; classical sources are in the public domain. See [LICENSE](LICENSE).
