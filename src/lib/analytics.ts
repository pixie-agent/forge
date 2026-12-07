/**
 * Cloudflare Web Analytics(平台自身页面的访问统计,不使用 cookie,不需要同意横幅)。
 *
 * 两处用到,必须用同一个站点令牌(各环境在 vars 里各配各的,AGENTS.md §2):
 *   - 场景页面(src/routes/seo.ts):Worker 直接生成 HTML,把 beacon 写进 <head>;
 *   - 平台首页(src/index.ts 的 SPA 兜底):静态 index.html 在 Worker 里原样返回,返回前把 beacon
 *     注入 </head> 之前。首页是单页应用,必须带 `spa: true`,否则只记到首次整页加载,
 *     站内路由切换的浏览量会全部丢失(见 docs/FORGE2.md §22.7)。
 *
 * 令牌为空 = 不注入(功能关闭)。令牌是公开值,会出现在 HTML 里,不是密钥。
 *
 * **令牌(token)与 site tag 不是同一个值,不要混用**:beacon 的 `data-cf-beacon` 里要的是站点的令牌
 * (Dashboard → Web Analytics → 该站点 → 手动 snippet 里的 token),它决定数据记到哪个站点;
 * site tag 只用于在 GraphQL Analytics API 里查询(`rumPageloadEventsAdaptiveGroups` 按 `siteTag` 过滤)。
 * 把 site tag 当令牌填进 `vars.WEB_ANALYTICS_TOKEN`(或反过来)都不会报错 —— beacon 照常加载,
 * 但数据会记到别的站点上。2026-12-07 之前生产填的就不是 app.1forgen.site 这个站点的令牌:数据记在另一个站点,
 * 首页的访问没有记到应该记的地方。
 */

/** 手动 snippet;`spa` 为 true 时统计单页应用的前端路由切换 */
export function analyticsSnippet(token: string | undefined, opts: { spa: boolean }): string {
  if (!token) return ''
  // 防止令牌里出现 < 时提前闭合 <script>
  const config = JSON.stringify({ token, ...(opts.spa ? { spa: true } : {}) }).replace(/</g, '\\u003c')
  // data-forge-analytics:与前端 web/src/components/CloudflareAnalytics.tsx 约定的标记。
  // 两边都可能加载 beacon,任一方先加载后,另一方看到这个标记就不再重复加载(否则一次访问会被记两次)。
  return `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='${config}' data-forge-analytics="1"></script>`
}

/**
 * 把 beacon 注入一份 HTML 响应(首页用)。只处理 200 的 text/html;其它状态码、其它类型、
 * 已经带 beacon 的响应、令牌为空时都原样返回,不改动正文。
 */
export async function injectAnalytics(res: Response, token: string | undefined): Promise<Response> {
  if (!token || res.status !== 200) return res
  const type = res.headers.get('content-type') || ''
  if (!type.startsWith('text/html')) return res
  const html = await res.text()
  if (html.includes('cloudflareinsights')) return new Response(html, res)
  const snippet = analyticsSnippet(token, { spa: true })
  const marker = /<\/head>/i
  const body = marker.test(html) ? html.replace(marker, `${snippet}\n</head>`) : html.replace(/<\/body>/i, `${snippet}</body>`)
  const headers = new Headers(res.headers)
  // 正文被改写过,按字节长度重新声明,并避免与静态资源的缓存头冲突
  headers.delete('content-length')
  headers.set('content-length', String(new TextEncoder().encode(body).length))
  return new Response(body, { status: res.status, statusText: res.statusText, headers })
}
