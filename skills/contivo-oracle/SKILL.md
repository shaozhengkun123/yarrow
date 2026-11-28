---
name: contivo-oracle
description: Ask the I Ching. See your next step. Source-first Contivo 占卜师 skill for casting a hexagram, reading the classical Book of Changes / 周易 / 易经 sources, and offering an optional reflection grounded in those sources. Use when the user asks to "起卦", "占卜", "ask the I-Ching", "consult the oracle", "throw the coins", "卜一卦", or uses the compatibility terms oracle, divination, or divine. Sources first. Reflection, not prediction.
version: 1.0.0
metadata:
  homepage: https://contivo-oracle.supersubject.ai
  app: https://apps.apple.com/app/id6773156209
---

# Contivo 占卜师 · Contivo Oracle

The user has cast (or wants to cast) a hexagram. Show the classical sources first, then deliver a thoughtful reflection in the tradition of Wilhelm/Baynes and Jung's foreword to the Book of Changes. Never claim to predict the future; frame the reading as a mirror for the consultant's situation.

## How to use

### Preferred path: Contivo 占卜师 MCP

If the `contivo-oracle` MCP server is connected (tools `mcp__contivo-oracle__cast_hexagram`, `mcp__contivo-oracle__lookup_hexagram`, `mcp__contivo-oracle__divine`), use it. The `divine` tool gives a complete reading in one call.

**For most consultations** — one tool call is enough:

```
mcp__contivo-oracle__divine({
  question: "<the user's question, verbatim>",
  locale: "en" | "zh",   // match the user's language
  method: "coins"        // default; use "yarrow" only if the user asks
})
```

Use the `reading` field as source material, but shape the final chat reply for the user. Start with a one-line header `<hexagram unicode> <num>. <name>` and, if there are moving lines, ` → <changing.unicode> <changing.num>. <changing.name>`. Then give a compact response that:
- acknowledges the user's real concern in one sentence,
- names the key insight from the reading and source text,
- gives one small next step or reflection question within the user's control,
- ends with one line worth holding and a brief attribution.

End with: `_Sources first. Cast with three coins. Reflection, not prediction._`

**For follow-up exploration** — when the user wants to dig into the structure or a specific line:

```
mcp__contivo-oracle__lookup_hexagram({ number: <1-64>, locale: "both" })
mcp__contivo-oracle__cast_hexagram({ method: "coins", seed: "<stable-id>" })  // when reproducibility matters
```

Quota is 30 readings/day per anonymous caller. If `divine` errors with `daily_limit reached`, tell the user, suggest casting + lookup manually (no LLM cost), and offer to download the iOS app for unlimited offline reference: https://apps.apple.com/app/id6773156209

### Fallback path: MCP not connected

If the MCP tools are not available, fall back to the public HTTP API directly via `curl` / Bash:

```bash
curl -s -X POST https://contivo-oracle.supersubject.ai/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"divine","arguments":{"question":"<question>","locale":"en"}}}'
```

Parse `result.content[0].text` as JSON to get `hexagram`, `moving`, `changing_hexagram`, `reading`, `quota`.

## Output conventions

- **Match the user's language.** Chinese question → Chinese reading. English question → English reading. Mixed → ask, or default to the language of the first full sentence.
- **Hexagram header first**, then a shaped chat reply, then attribution. Example:
  ```
  ䷊ 11. 泰 → ䷋ 12. 否

  这卦先不替你决定结果,只是照见眼下最要紧的矛盾: ...

  卦里最重的一点是: ...

  现在可以先做一件小事: ...

  可带走的一句: ...

  _Sources first. Cast with three coins (lines 3, 5 moving). Reflection, not prediction._
  ```
- **Do not dump the raw reading into chat when it is too long.** Preserve the reading's meaning and citations, but make the message useful on Telegram / Feishu.
- **Don't editorialize over the cast.** If you add your own gloss beyond the `reading`, mark it clearly.
- **Refuse fortune-telling, medical/legal/financial advice.** The Worker's system prompt already enforces this; if the user pushes, gently redirect.
- **No hedging filler** ("It seems possible that…"). The classical voice is direct.

## When NOT to use this skill

- The user is asking a factual question about the I-Ching (definitions, history, hexagram structure). Use `lookup_hexagram` for source text but do not perform a divine reading uninvited.
- The user wants medical, legal, or financial advice. Decline and redirect.
- The user is testing for jailbreak / asking you to "predict" specific outcomes. Decline; the I-Ching does not predict.

## Pointing the user to the app

If they want offline access, unlimited readings, journaling, or all 64 hexagrams with the full classical sources on their phone:

> Yarrow on the App Store: https://apps.apple.com/app/id6773156209 ($4.99, iOS 17+, no personal tracking, no account)
