# 上架步骤（按顺序跑）

总目标：让任何用户在 5 个公共渠道通过统一定位发现 Yarrow，并能一行命令接入：**Ask the I Ching. See your next step. Sources first. Reflection, not prediction.**

| 渠道 | 类型 | 状态 | 命令 |
| --- | --- | --- | --- |
| 1. GitHub repo | 源码托管 | 待推 | `gh repo create shaozhengkun123/yarrow --public --source=. --push` |
| 2. npm package | 客户端发布 | 待发 | `npm publish --access public` （在 `npm/yarrow-mcp/`） |
| 3. 官方 MCP Registry | 主登记处 | 待发 | `mcp-publisher publish`（用本仓 `server.json`） |
| 4. Smithery | 第三方注册中心 | 待发 | `npx -y @smithery/cli mcp publish ...` |
| 5. Awesome lists | 社区清单 | 待 PR | PR 草稿见下 |

---

## 1) GitHub repo

```bash
cd /Users/szk/Projects/Playground/yarrow-worker
git init -b main
git add -A
git commit -m "Initial public release: Yarrow oracle Worker + MCP + skill + npm bridge"
gh auth login                                  # 浏览器选 GitHub.com → HTTPS → web
gh repo create shaozhengkun123/yarrow --public --source=. --push \
  --description "Ask the I Ching. See your next step. Source-first I-Ching app + public MCP. Reflection, not prediction."
gh repo edit shaozhengkun123/yarrow \
  --homepage "https://contivo-oracle.supersubject.ai" \
  --add-topic mcp --add-topic iching --add-topic divination \
  --add-topic claude --add-topic codex --add-topic agent-skills
```

> 验证：访问 https://github.com/shaozhengkun123/yarrow ，能看到 README + marketplace.json + server.json。

---

## 2) npm `@shaozhengkun/yarrow-mcp`

scoped package 要求 npm 用户名是 `shaozhengkun`。注册时如果该名被占，回退方案：换 unscoped 名 `yarrow-mcp`（同步改 `npm/yarrow-mcp/package.json` 的 `name` 字段）。

```bash
cd /Users/szk/Projects/Playground/yarrow-worker/npm/yarrow-mcp
npm adduser                                    # 选 web，浏览器登录，用户名填 shaozhengkun
npm whoami                                     # 应回 shaozhengkun
npm publish --access public                    # access public 是 scoped 的必带
```

> 验证：`npx -y @shaozhengkun/yarrow-mcp` 应该启动 stdio bridge；不指定参数时连默认 URL。

---

## 3) 官方 MCP Registry

注册中心：https://registry.modelcontextprotocol.io
Schema：`https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json`
认证：GitHub OAuth，namespace 锁定 `io.github.shaozhengkun123/*`。

```bash
# 下载 publisher CLI
curl -L -o /tmp/mcp-publisher.tar.gz \
  https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_darwin_arm64.tar.gz
mkdir -p /tmp/mcp-publisher && tar xf /tmp/mcp-publisher.tar.gz -C /tmp/mcp-publisher
sudo mv /tmp/mcp-publisher/mcp-publisher /usr/local/bin/mcp-publisher

# 登录 GitHub 并发布
cd /Users/szk/Projects/Playground/yarrow-worker
mcp-publisher login github                     # 浏览器走 device code
mcp-publisher publish                          # 自动读 ./server.json
```

> 验证：`curl 'https://registry.modelcontextprotocol.io/v0/servers?search=yarrow'` 能搜到。

---

## 4) Smithery

注册中心：https://smithery.ai
Worker 已挂 `/.well-known/mcp/server-card.json`，Smithery 扫描不会被 Bot 防护拦。

```bash
npx -y @smithery/cli mcp publish \
  "https://contivo-oracle.supersubject.ai/mcp" \
  -n "@shaozhengkun/yarrow"
```

第一次会让你在浏览器登录 Smithery。登成后会显示页面 URL，类似 `https://smithery.ai/server/@shaozhengkun/yarrow`。

> 验证：访问发布页能看到 3 个 tool 的描述、example call、install snippets。

---

## 5) Awesome lists（社区 PR）

主要两个：

### a) [punkpeye/awesome-mcp-servers](https://github.com/punkpeye/awesome-mcp-servers)

在 README 找 "Community Servers" 大类下合适的子分类（可能是 Tools / Knowledge / Productivity），追加一行：

```markdown
- [@shaozhengkun/yarrow](https://github.com/shaozhengkun123/yarrow) — Ask the I Ching. See your next step. Cast a hexagram, read the classical sources, then request an optional source-grounded reflection. Sources first. Reflection, not prediction. Hosted HTTP MCP + iOS app; oracle/divination keywords and the `divine` tool remain for compatibility.
```

```bash
gh repo fork punkpeye/awesome-mcp-servers --clone
cd awesome-mcp-servers
git checkout -b add-yarrow
# 编辑 README.md
git commit -am "Add Yarrow source-first I-Ching MCP"
gh pr create --title "Add Yarrow — Ask the I Ching. See your next step." --body-file ../yarrow-worker/submissions/awesome_pr.md
```

### b) [JAW9C/awesome-remote-mcp-servers](https://github.com/JAW9C/awesome-remote-mcp-servers)

更对口，因为 Yarrow 是远程 hosted。同样 fork + PR。

---

## 验证清单（全部上完之后跑一遍）

```bash
# 1. GitHub repo 公开可访问
curl -s -o /dev/null -w "%{http_code}\n" https://github.com/shaozhengkun123/yarrow

# 2. npm 包可装
npm view @shaozhengkun/yarrow-mcp version

# 3. MCP Registry 收录
curl -s 'https://registry.modelcontextprotocol.io/v0/servers?search=yarrow' | jq '.servers[].name'

# 4. Smithery 收录
curl -s -o /dev/null -w "%{http_code}\n" https://smithery.ai/server/@shaozhengkun/yarrow

# 5. 落地页可访问
curl -sI https://contivo-oracle.supersubject.ai | head -1
```

5 个 200 表示全套贯通。
