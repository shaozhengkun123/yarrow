// Contivo 占卜师 · 简版隐私政策与服务条款（公网 MCP 服务的自留法律页）。
// 详细的 App 隐私说明仍在 Pages 站 yarrow.pages.dev/privacy。

const shell = (title: string, body: string) => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin:0; padding:32px 20px 72px; font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",system-ui,sans-serif; line-height:1.8; font-size:15px; }
  main { max-width: 720px; margin: 0 auto; }
  h1 { font-size: 22px; margin: 0 0 6px; }
  h2 { font-size: 15px; margin: 26px 0 6px; }
  p, li { color: inherit; }
  .lede { opacity: .7; font-size: 13px; margin: 0 0 22px; }
  code { background: rgba(127,127,127,.15); padding: 1px 5px; border-radius: 4px; }
</style>
</head>
<body>
<main>
<h1>${title}</h1>
<p class="lede">Contivo 占卜师 · 蓍草易经与塔罗（服务域名：contivo-oracle.supersubject.ai · 生效日期：2026-11-28）</p>
${body}
</main>
</body>
</html>
`;

export const PRIVACY_HTML = shell(
  "隐私政策 · Contivo 占卜师",
  `<h2>收集什么</h2>
<p>本服务只提供公开的易经六十四卦卦辞、大象、彖传、朱熹《周易本义》、焦氏易林、白话题解等公开典籍文本，以及一次性起卦结果。</p>
<p>请求本身不要求账号。服务端会记录调用时间、来源类型、所用语言与字符数等聚合计数，用于限流与容量管理；<b>不保存你的问题文本、卦象结果或设备标识</b>，也不做跨请求的用户画像。</p>

<h2>第三方</h2>
<p>起卦解读的生成环节会调用第三方大模型服务，该次调用会包含你的问题文本与所用方法，用于生成回复。除此之外不向第三方共享你的信息。</p>

<h2>保留多久</h2>
<p>聚合计数按日聚合、不可回溯到个人；匿名反馈记录最长保留 180 天后过期。</p>

<h2>你怎么控制</h2>
<p>本服务没有账号体系，也没有可检索的个人信息库。若你认为某次调用涉及你的隐私内容，可通过 <a href="https://contivo-actuary.supersubject.ai/support">支持页</a> 联系我们说明，我们会停止该调用链路的日志留存。</p>

<h2>变更</h2>
<p>本页如有变更，会在本页更新生效日期。</p>`
);

export const TERMS_HTML = shell(
  "服务条款 · Contivo 占卜师",
  `<h2>这是什么</h2>
<p>Contivo 占卜师是一个面向 AI 工具的公开只读服务：它返回公开典籍文本与起卦结果，并按这些来源生成解读。</p>

<h2>免费与限流</h2>
<p>服务免费、只读，每个匿名设备每天 30 次解读额度。超出后当日不再受理。</p>

<h2>责任边界</h2>
<p>解读是镜子，不是预言。本服务不提供医疗、法律、财务或投资建议，不保证任何未来结果。请勿用它的输出做重大决策的唯一依据。</p>

<h2>知识产权</h2>
<p>典籍原文属于其原始著作权人；本服务仅作检索与引用。生成式解读文本可自由使用。</p>

<h2>服务变更</h2>
<p>本服务可随时调整或下线，不另行通知。</p>`
);
