# Yarrow — Ask the I Ching. See your next step.

**Sources first. Reflection, not prediction.** 以下配置把 Yarrow 的 source-first I-Ching reflection 服务接到主流 Agent 平台；`yarrow-oracle` 端点、`divine` 工具以及 oracle / divination 搜索词继续保留兼容性。

公共端点（HTTP MCP，JSON-RPC 2.0，protocol `2025-03-26`）：

```
https://contivo-oracle.supersubject.ai/mcp
```

工具：
- `cast_hexagram` — 起卦（硬币 / 揲蓍 / 随机），返回主卦 + 动爻 + 变卦
- `lookup_hexagram` — 按卦号取古籍原文（杨天才 / 朱熹 / 断易天机 / 白话题解）
- `lookup_yilin` — 按主卦与变卦取本地《焦氏易林》来源，不调用 AI
- `divine` — 先显示古典来源，再给出基于来源的 Wilhelm/Baynes 风格反思（限 30 次/天/匿名 ID；不作预测）

CORS 全开，匿名走 `device_id` 或对端 IP 计额度。

## 客户端速查

| 客户端           | 配置文件                                                         | 直连 HTTP | stdio 桥接（推荐兼容路径）  |
| ---------------- | ---------------------------------------------------------------- | --------- | --------------------------- |
| Claude Code      | `~/.claude.json` → `mcpServers`                                  | ✅ 原生   | n/a                         |
| Claude Desktop   | `~/Library/Application Support/Claude/claude_desktop_config.json`| ✅ 新版   | `mcp-remote`（旧版兜底）    |
| Codex CLI        | `~/.codex/config.toml` → `[mcp_servers.xxx]`                     | ❌ 仅 stdio | `mcp-remote`              |
| Hermes           | `~/.hermes/profiles/<agent>/config.yaml` → `mcp_servers:`        | ❌ 仅 stdio | `mcp-remote`              |
| Cursor / Cline   | 各自 settings JSON                                               | ✅ 原生   | n/a                         |
| OpenClaw         | 当前归档，未上线                                                 | —         | —                           |

`mcp-remote` 是官方 stdio↔HTTP 转换器，`npx -y mcp-remote <url>` 即可，第一次会自动下载到 npm 缓存。建议显式给绝对路径 `/opt/homebrew/bin/npx`，hermes 记录过 npx 必须绝对路径的坑。

---

## 1) Claude Code（本机已配）

`~/.claude.json` 的 `mcpServers` 节点加：

```json
"contivo-oracle": {
  "type": "http",
  "url": "https://contivo-oracle.supersubject.ai/mcp"
}
```

`/mcp` 应能看到 `yarrow connected`。Skill 已在 `~/.claude/skills/yarrow/` —— 用户说"起一卦"会自动触发 `divine`。

## 2) Claude Desktop

新版（2026 Q1 之后）原生支持 HTTP：

```json
{
  "mcpServers": {
    "contivo-oracle": {
      "url": "https://contivo-oracle.supersubject.ai/mcp"
    }
  }
}
```

老版本 / 没看到工具时，换 stdio 桥接：

```json
{
  "mcpServers": {
    "contivo-oracle": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://contivo-oracle.supersubject.ai/mcp"]
    }
  }
}
```

改完重启 Claude Desktop。

## 3) Codex CLI

`~/.codex/config.toml` 追加：

```toml
[mcp_servers.contivo-oracle]
command = "/opt/homebrew/bin/npx"
args = ["-y", "mcp-remote", "https://contivo-oracle.supersubject.ai/mcp"]
```

下一次 `codex` 启动即可见到 `yarrow.cast_hexagram` 等四个工具。

## 4) Hermes（按 agent 选择性挂载）

每个 profile 的 `config.yaml` 在 `mcp_servers:` 节点下加：

```yaml
mcp_servers:
  yarrow:
    command: /opt/homebrew/bin/npx
    args:
      - -y
      - mcp-remote
      - https://contivo-oracle.supersubject.ai/mcp
    tools:
      prompts: false
      resources: false
```

推荐挂载位（**精准而非全量**，参照设备规则"不要给量化加 postgres MCP 共用 hindsight-embed"的原则）：

| Agent                    | 挂不挂 | 原因                                                            |
| ------------------------ | ------ | --------------------------------------------------------------- |
| **shaoyong** (康节)      | ✅ 必挂 | 易学伴侣，本来就是 yixue-kb 的同源底层；起卦能力是核心          |
| **quanzhi** (知定堂超助) | ✅ 推荐 | 私人助理性质，给朋友提供"起一卦看看"是高频自然语句              |
| **azula** (学习伴侣)     | 可选   | 女儿的伴侣，仅当你愿意她接触《周易》时开                        |
| pangu / lu-xun / maliang | 不挂   | 创作 / 内容向，无须占卜接口                                     |
| 量化四人组（chongzhi / fanli / mozi / fazheng）| 不挂 | 严格按 memory：量化 agent 不混"非量化语义"的 MCP |
| supersubject*            | 不挂   | 量化数据通道；同上                                              |

挂上后：

```bash
hermes --profile shaoyong reload-mcp
# 或
hermes --profile shaoyong restart
```

`mcp_reload_confirm: true` 是各 profile 默认值，会问一次确认再生效。

### 在 hermes agent 系统提示里给一句默认行为

shaoyong / quanzhi 的 `SOUL.md`（或对应人设档）可加：

> 当用户说"起一卦 / 卜一卦 / 占一下 / cast / consult the oracle"，直接调用 `yarrow__divine`，按返回的 reading 输出，加一行卦象 header 和 attribution。不解读未来、不算命、不给医疗法律财务建议。

---

## OpenClaw

OpenClaw 现在在 `.archive/openclaw`（2026-05-09 归档），`.openclaw.pre-migration` 仍是迁移前快照。等迁移恢复后再补：当时它的 MCP 注册逻辑跟 Claude Code 同源，预计就是同一段 JSON。

---

## 自检命令

任何客户端连完后，跑一次：

```bash
curl -s -X POST https://contivo-oracle.supersubject.ai/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq '.result.tools[].name'
```

应输出：
```
"cast_hexagram"
"lookup_hexagram"
"lookup_yilin"
"divine"
```

跑一卦验通路：

```bash
curl -s -X POST https://contivo-oracle.supersubject.ai/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"cast_hexagram","arguments":{"method":"coins","seed":"hello"}}}' \
  | jq '.result.content[0].text' -r | jq '.hexagram.num, .hexagram.name'
```

## 限额与升级路径

- 匿名 30 次/天/ID（device_id 优先，IP 兜底）
- 超额返回 `daily_limit reached` 错误码；Skill 已写好兜底文案，引导用 `lookup_hexagram`（无 LLM 成本）或下载 iOS App
- 想给特定朋友 / agent 提额：未来在 Worker 上加一个 `X-Yarrow-Token` 头校验，本地白名单存 KV；目前不做
