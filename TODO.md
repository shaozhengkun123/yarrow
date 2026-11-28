# Yarrow TODO

## 接入 yixue-kb 新数据(优先级:中,2026-05-26 立；2026-07-06 部分完成)

**背景**: yixue-kb 是康节(shaoyong)agent + Yarrow 占卜 app 的**共同底层知识库**, 会持续扩充易学典籍。Yarrow 现在仍以本地 bundle 为主，但 `hexagrams.json` 已合并部分 yixue-kb structured 数据，保证 app 离线可用。

**2026-07-06 已接入**:
- `structured/yilin.json` (焦氏易林 4096 林辞,本卦×之卦 dict) 已合并进 iOS / Android / Worker 的 `hexagrams.json`，起卦结果页和 AI prompt 会取对应「本卦之变卦」条目
- `structured/bagua.json` 的八卦属性 / 家族 / 先后天方位已合并进上下卦 metadata
- Pages 已生成中英 64 卦目录和 128 个卦页；公开文案已说明「基础资料本地保存、离线可用，AI 解读才联网」
- Worker MCP 已新增 `lookup_yilin`

**仍未接入的数据**:
- `structured/ditianshui_shang.json` (滴天髓上 9 章) — 涉及命理时引用
- `index/fulltext.sqlite` (FTS5 全文索引) — 任何关键词检索

**后续路线**:
1. **继续 bundle structured JSON**: 适合 Yarrow 主线内的经典参考，优点是离线可用；缺点是要发新版。
2. **Worker 远程查 FTS**: 适合全文检索 / agent 查询，需把 SQLite 转成 D1/R2/KV 或独立检索服务。

**决策待办**: 全文搜索是否进入 Yarrow 主 app；命理、起名、堪舆类 structured 暂不默认进入，避免偏离「周易省察」主线。

**易学知识库会持续扩充**:
- 新书 OCR + structured(按价值判断,FTS 兜底)
- 新 prompt / 解卦模板
- 上面两条路决定后, 这些更新就能自动流到康节 + Yarrow 两端
