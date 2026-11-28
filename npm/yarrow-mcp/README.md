# @shaozhengkun/yarrow-mcp

**Ask the I Ching. See your next step.**

This package is the stdio MCP bridge to the [Yarrow I-Ching service](https://github.com/shaozhengkun123/yarrow). It connects compatible clients to the stable `yarrow-oracle` endpoint: cast a hexagram, read the classical sources, then request an optional reflection grounded in those sources.

**Sources first. Reflection, not prediction.** The `divine` tool and the `oracle` / `divination` terms remain available for client and search compatibility.

For clients that only speak stdio MCP — Codex CLI, Hermes, older Claude Desktop, custom agents — this package wraps `mcp-remote` and pins it to the public Yarrow HTTP MCP endpoint so you don't need to remember the URL or the flags.

## Use it

### Codex CLI

`~/.codex/config.toml`:

```toml
[mcp_servers.contivo-oracle]
command = "npx"
args = ["-y", "@shaozhengkun/yarrow-mcp"]
```

### Claude Desktop (older versions, no native HTTP MCP)

`~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "contivo-oracle": {
      "command": "npx",
      "args": ["-y", "@shaozhengkun/yarrow-mcp"]
    }
  }
}
```

### Hermes per-profile

```yaml
mcp_servers:
  yarrow:
    command: /opt/homebrew/bin/npx
    args:
      - -y
      - "@shaozhengkun/yarrow-mcp"
    tools:
      prompts: false
      resources: false
```

### Bare invocation

```bash
npx @shaozhengkun/yarrow-mcp
```

Speaks stdio MCP on stdin/stdout; useful for piping into a custom client.

## Tools you get

- `cast_hexagram` — cast a hexagram (coins / yarrow stalks / random), seedable.
- `lookup_hexagram` — fetch a hexagram's classical commentary (杨天才 / 朱熹 / 断易天机 / 白话).
- `lookup_yilin` — fetch the 焦氏易林 verse for a primary/changing hexagram pair; local source lookup, no AI call.
- `divine` — source-first consultation: cast, read the classical sources, then receive an optional Wilhelm/Baynes-style reflection. 30/day per anonymous caller.

## Self-host

If you've forked and deployed your own Worker, point this bridge at it:

```bash
YARROW_MCP_URL=https://your.workers.dev/mcp npx @shaozhengkun/yarrow-mcp
```

## License

MIT. The underlying classical I-Ching sources are public domain.
