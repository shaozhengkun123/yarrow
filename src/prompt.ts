// Contivo 占卜师 · 可复制粘贴提示词（人贴给自己的 AI 工具）。
// 同一份文本也放在 Contivo 统一入口页（contivo.supersubject.ai）的 contivo-prompts.mjs；
// 两处各有一份，改动时需同步。

export const ORACLE_PROMPT = `我要问一件事，请用「Contivo 占卜师」给我一个易经或塔罗的解读。

服务地址（Streamable HTTP，无需鉴权；每个匿名设备每天 30 次）：https://contivo-oracle.supersubject.ai/mcp

如果你的工具支持 MCP，加这一行即可：
{ "mcpServers": { "contivo-oracle": { "type": "streamable-http", "url": "https://contivo-oracle.supersubject.ai/mcp" } } }

如果你的工具不支持 MCP，用 HTTP 直接调 JSON-RPC：
curl -s -X POST https://contivo-oracle.supersubject.ai/mcp -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"divine","arguments":{"question":"<你的问题>"}}}'

可用工具：divine（起卦并给完整解读）、cast_hexagram（起卦）、lookup_hexagram（查卦辞与经典原文）、lookup_yilin（易林）、cast_tarot / tarot_reading（塔罗）、two_lenses（易经与塔罗双视角看同一问题）。

回答纪律：
1. 先给卦象与经典原文（卦辞、大象、彖传、朱熹《周易本义》等），再给解读。
2. 解读是镜子，不是预言。不许说「一定会发生」「必然如此」。
3. 注明所用方法（蓍草 / 三枚铜钱 / 塔罗牌）与具体出处。
4. 解读要落到「我下一步该注意什么」，但不要替我做决定。`;
