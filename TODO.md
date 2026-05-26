# Yarrow TODO

## 接入 yixue-kb 新数据(优先级:中,2026-05-26 立)

**背景**: yixue-kb 是康节(shaoyong)agent + Yarrow 占卜 app 的**共同底层知识库**, 会持续扩充易学典籍。现在 yixue-kb 已 30 本入库 / 74k chunks / FTS5,Yarrow 只用了一份 `hexagrams.json` 快照, **接触不到** yilin / ditianshui / 其他 27 本书 + FTS。

**已有但 Yarrow 还没用上的数据**:
- `structured/yilin.json` (焦氏易林 4096 林辞,本卦×之卦 dict) — 起卦时如果有动爻得变卦, 可直接取对应林辞拼进 prompt
- `structured/ditianshui_shang.json` (滴天髓上 9 章) — 涉及命理时引用
- `index/fulltext.sqlite` (74k chunks, 30 本书 FTS5) — 任何关键词检索

**两条路**:
1. **iOS bundle 塞新文件**: 2.3MB 可接受,但 OTA 不了,要发新版
2. **worker 远程查**: yixue-kb 数据放云端(R2/D1/KV),worker 起卦时按需拉。活,但要起新服务

**决策待办**: 先想清楚 Yarrow 的产品节奏(发版频率 / 是否做内容运营),再选路线。

**易学知识库会持续扩充**:
- 新书 OCR + structured(按价值判断,FTS 兜底)
- 新 prompt / 解卦模板
- 上面两条路决定后, 这些更新就能自动流到康节 + Yarrow 两端
