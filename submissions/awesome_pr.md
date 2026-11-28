# Add Yarrow — Ask the I Ching. See your next step. (hosted HTTP MCP)

Adding **Yarrow** to the list:

> **[@shaozhengkun/yarrow](https://github.com/shaozhengkun123/yarrow)** — Ask the I Ching. See your next step. Cast a hexagram, read the classical sources (杨天才, 朱熹《周易本义》, 断易天机), then request an optional Wilhelm/Baynes-style reflection grounded in those sources. Sources first. Reflection, not prediction. Hosted HTTP MCP + iOS app. The `divine` tool and oracle/divination terms remain for compatibility.

## Quick facts

- **Endpoint**: `https://contivo-oracle.supersubject.ai/mcp` (streamable HTTP MCP)
- **Tools**: `cast_hexagram`, `lookup_hexagram`, `lookup_yilin`, `divine`
- **Quota**: 30 readings/day per anonymous caller (device_id or IP)
- **Auth**: none required
- **Source**: MIT, https://github.com/shaozhengkun123/yarrow
- **Companion iOS app**: https://apps.apple.com/app/id6773156209

## Why it's worth listing

Yarrow is built around a source-first workflow rather than a prediction claim. It includes the full classical commentary apparatus (modern translations of 卦辞/爻辞, 朱熹's 周易本义 original Chinese, 断易天机 historical anecdotes, 白话 plain-language notes, and local 焦氏易林 data). The Worker keeps oracle/divination as compatibility keywords while enforcing explicit boundaries against fortune-telling, medical, legal, and financial advice — the system prompt is open source and visible in the repo.

It also ships as a Claude Code / Codex plugin via this repo's `.claude-plugin/marketplace.json`, so users can `claude plugin marketplace add https://github.com/shaozhengkun123/yarrow` and get the skill + MCP installed in one step.

## Test

```bash
curl -s -X POST https://contivo-oracle.supersubject.ai/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq '.result.tools[].name'
```

Expected: `"cast_hexagram"`, `"lookup_hexagram"`, `"lookup_yilin"`, `"divine"`.
