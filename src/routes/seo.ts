/**
 * 给搜索引擎和 AI 工具读的平台页面(见 docs/FORGE2.md §29)。
 *
 * 为什么放在 Worker 里而不是前端:平台首页是客户端渲染的 SPA,爬虫不执行脚本,只能读到
 * web/index.html 里写死的标题;而静态目录里没有 robots.txt / sitemap.xml,这两个地址以前
 * 一路落到 SPA 兜底,返回的是首页 HTML。这里的三类响应全部由 Worker 直接生成:
 *
 *   /robots.txt            纯文本,允许所有爬虫,只屏蔽 /api/,写明网站地图地址
 *   /sitemap.xml           XML 网站地图:首页 + 12 个场景页,带 lastmod 与 hreflang
 *   /llms.txt              给 AI 工具看的纯文本说明(是什么、能做什么、地址、额度、定价)
 *   /<scenario> 与 /zh/<scenario>
 *                          6 类使用场景 × 中英两套 = 12 个静态 HTML 页面,正文直接写在响应里,
 *                          不依赖浏览器脚本;文案数据在 src/lib/seopages.ts
 *
 * 注册顺序:这些路由必须在 src/index.ts 的 SPA 兜底之前(在 serve.ts 之前挂载)。
 * 场景页不影响已有的页面与接口:/api/*、/s/:slug、/p/:token 与用户生成的站点都不经过这里。
 */

import { Hono } from 'hono'
import type { Env } from '../types'
import { GITHUB_URL, SCENARIOS, SHOWCASE, SITE_BADGE_FAQ, SITE_ORIGIN, findScenario, type Scenario, type ScenarioCopy, type ScenarioFaq, type SeoLang } from '../lib/seopages'
import { publicSiteOrigin } from '../lib/slug'
import { analyticsSnippet } from '../lib/analytics'
import { indexNowRoutes, submitToIndexNow } from '../lib/indexnow'

const app = new Hono<{ Bindings: Env }>()

/**
 * IndexNow 密钥文件:GET /<INDEXNOW_KEY>.txt 返回 key 本身(见 src/lib/indexnow.ts)。
 * 挂在所有 SEO 路由之前,因而也在 src/index.ts 的 SPA 兜底之前。未命中密钥文件的路径一律 next()
 * 交给下面的路由,所以它不改变其它任何路径的响应。
 */
app.route('/', indexNowRoutes())

/**
 * 非生产环境(staging 的 vars.ENVIRONMENT = 'staging')一律不收录:这些页面是公开可访问的静态 HTML,
 * 没有 noindex 就会被搜索引擎当成与生产重复的内容。生产不设 ENVIRONMENT,不受影响。
 * 只加在本模块自己返回的响应上 —— 不要写成 `await next()` 之后再设响应头的中间件:
 * 本子应用挂载在 '/',那样的中间件会连后面注册的首页、/login 等 SPA 路由一起打上标记。
 */
function robotsHeaders(env: Env): Record<string, string> {
  return env.ENVIRONMENT ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}
}

/** XML 转义(属性值与文本节点都适用) */
function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 规范地址:始终指向生产域名,不受当前请求 Host 影响(staging 上也指向生产,避免测试页被收录) */
function canonicalOrigin(env: Env): string {
  return publicSiteOrigin(env.PUBLIC_BASE_URL, undefined)
}

/** JSON-LD 里的文本要防 </script> 提前闭合 */
function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

/** 场景页的试用入口:统一带 utm,注册来源在后台按 utm_source 分组(见 docs/FORGE2.md §28) */
function tryUrl(scenarioId: string): string {
  const params = new URLSearchParams({
    utm_source: 'seo',
    utm_medium: 'organic',
    utm_campaign: 'scenario',
    utm_content: scenarioId,
  })
  return `${SITE_ORIGIN}/?${params.toString()}`
}

const LASTMOD = '2026-12-12'

// ─────────────────────────── 页面公共片段 ───────────────────────────

/** 内联样式:场景页不加载 SPA 的样式表,自成一套;以手机宽度为基准,宽屏时居中限宽 */
const PAGE_CSS = `
:root{color-scheme:light;--fg:#17181c;--muted:#5b6070;--line:#e4e6ec;--bg:#ffffff;--soft:#f6f7fa;--accent:#3b5bfd;--accent-fg:#ffffff}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif}
a{color:var(--accent)}
.wrap{max-width:960px;margin:0 auto;padding:0 20px}
header.site{border-bottom:1px solid var(--line)}
header.site .wrap{display:flex;align-items:center;justify-content:space-between;height:56px}
.brand{font-weight:700;font-size:18px;color:var(--fg);text-decoration:none;letter-spacing:.2px}
.lang{font-size:14px;color:var(--muted);text-decoration:none}
main{padding:40px 0 56px}
h1{font-size:30px;line-height:1.3;margin:0 0 16px;letter-spacing:-.2px}
.lead{font-size:18px;color:var(--muted);margin:0 0 32px;max-width:46em}
h2{font-size:22px;line-height:1.35;margin:48px 0 16px}
.grid{display:grid;grid-template-columns:1fr;gap:16px;padding:0;list-style:none;margin:0}
.grid h3{font-size:17px;margin:0 0 6px}
.grid p{margin:0;color:var(--muted)}
ol.steps{margin:0;padding-left:22px}
ol.steps li{margin:0 0 14px}
ol.steps strong{display:block;font-size:17px;margin-bottom:2px}
ol.steps p{margin:0;color:var(--muted)}
ul.plain{margin:0;padding-left:20px;color:var(--muted)}
ul.plain li{margin:4px 0}
.notice{background:var(--soft);border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin:40px 0 0}
.notice h2{margin:0 0 8px;font-size:17px}
.notice p{margin:0;color:var(--muted);font-size:15px}
.cases{display:grid;grid-template-columns:1fr;gap:16px;padding:0;list-style:none;margin:0}
.cases a{display:block;border:1px solid var(--line);border-radius:12px;padding:16px 18px;text-decoration:none;color:inherit}
.cases a:hover,.cases a:focus-visible{border-color:var(--accent)}
.cases strong{display:block;color:var(--accent)}
.cases span{color:var(--muted);font-size:14px}
details{border-bottom:1px solid var(--line);padding:14px 0}
details summary{cursor:pointer;font-weight:600;font-size:16px}
details p{margin:10px 0 0;color:var(--muted)}
.cta{margin:56px 0 0;padding:32px 20px;background:var(--soft);border-radius:14px;text-align:center}
.cta h2{margin:0 0 8px}
.cta p{margin:0 0 20px;color:var(--muted)}
.btn{display:inline-block;background:var(--accent);color:var(--accent-fg);font-weight:600;font-size:16px;padding:12px 24px;border-radius:8px;text-decoration:none;min-height:44px;line-height:24px}
.btn:hover,.btn:focus-visible{filter:brightness(1.08)}
footer.site{border-top:1px solid var(--line);padding:24px 0 40px;font-size:14px;color:var(--muted)}
footer.site a{margin-right:16px}
@media (min-width:720px){
  h1{font-size:40px}
  .grid,.cases{grid-template-columns:1fr 1fr}
  main{padding:64px 0 80px}
}
`

/** 文案里只有中英两套,按语言取一组固定的小标签 */
const UI = {
  en: { brand: 'Forge', langLabel: '中文', htmlLang: 'en', nav: 'GitHub', footer: 'Forge turns a sentence into a published website.', ctaTitle: 'Try it for free', ctaBody: 'Sign up and get 5 free credits. No credit card needed.', ctaButton: 'Start for free with 5 credits', caseLabel: 'View site', benefits: 'What you get', steps: 'How it works', faqHeading: 'Common questions' },
  zh: { brand: 'Forge', langLabel: 'English', htmlLang: 'zh-CN', nav: 'GitHub', footer: '用一句话,做出可以上线的网站。', ctaTitle: '免费试用', ctaBody: '注册即送 5 次生成额度,无需绑定银行卡。', ctaButton: '免费试用,注册送 5 次', caseLabel: '查看网站', benefits: '你会得到什么', steps: '怎么做', faqHeading: '常见问题' },
} as const


// ─────────────────────────── 场景页 ───────────────────────────

interface PageUrls {
  /** 当前语言的规范地址 */
  self: string
  /** 另一种语言的地址 */
  other: string
  otherLang: string
}

function pageUrls(origin: string, scenario: Scenario, lang: SeoLang): PageUrls {
  const self = lang === 'en' ? scenario.path : scenario.zhPath
  const other = lang === 'en' ? scenario.zhPath : scenario.path
  return { self: `${origin}${self}`, other: `${origin}${other}`, otherLang: lang === 'en' ? 'zh-CN' : 'en' }
}

function caseUrl(origin: string, slug: string): string {
  // 示例站点在 <slug>.<平台域名>;取自 PUBLIC_BASE_URL 的主机名,与 slug.ts 的 publicSiteUrl 同一口径
  const host = new URL(origin).hostname
  return `https://${slug}.${host}/`
}

/** FAQPage 结构化数据:让搜索引擎把常见问题展示成可展开的问答(独立于下面的 SoftwareApplication) */
function faqJsonLd(faq: ScenarioFaq[]): string {
  return jsonLd({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: { '@type': 'Answer', text: f.answer },
    })),
  })
}

/** SoftwareApplication 结构化数据;offers 里写免费额度(价格 0),定价概况另见 llms.txt */
function scenarioJsonLd(copy: ScenarioCopy, urls: PageUrls, scenario: Scenario): string {
  return jsonLd({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Forge',
    url: urls.self,
    description: copy.description,
    applicationCategory: 'WebApplication',
    applicationSubCategory: scenario.id,
    operatingSystem: 'Web',
    inLanguage: urls.otherLang === 'en' ? 'zh-CN' : 'en', // 另一种语言是 en → 本页是中文
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', description: 'Free to sign up with 5 credits; each generation or edit costs 1 credit' },
    publisher: { '@type': 'Organization', name: 'Pixie Agent', url: GITHUB_URL },
  })
}

function renderScenario(copy: ScenarioCopy, scenario: Scenario, lang: SeoLang, origin: string, analyticsToken: string | undefined): string {
  const ui = UI[lang]
  const urls = pageUrls(origin, scenario, lang)
  const cases = scenario.showcase.map((key) => SHOWCASE[key]).filter(Boolean)
  const blocks = (items: { title: string; body: string }[]) =>
    items.map((b) => `<li><h3>${esc(b.title)}</h3><p>${esc(b.body)}</p></li>`).join('')
  const steps = (items: { title: string; body: string }[]) =>
    items.map((b) => `<li><strong>${esc(b.title)}</strong><p>${esc(b.body)}</p></li>`).join('')
  const list = (items: string[]) => items.map((i) => `<li>${esc(i)}</li>`).join('')
  // The page's own questions plus the one every scenario page carries (the "Built with Forge" link on free sites)
  const questions = [...copy.faq, SITE_BADGE_FAQ[lang]]
  const faq = questions.map((f) => `<details><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`).join('')
  const caseCards = cases
    .map(
      (ref) =>
        `<li><a href="${esc(caseUrl(origin, ref.slug))}" rel="noopener"><strong>${esc(lang === 'en' ? ref.nameEn : ref.name)}</strong><span>${esc(ui.caseLabel)} ↗</span></a></li>`,
    )
    .join('')

  return `<!doctype html>
<html lang="${ui.htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(copy.title)}</title>
<meta name="description" content="${esc(copy.description)}">
<link rel="canonical" href="${esc(urls.self)}">
<link rel="alternate" hreflang="${urls.otherLang}" href="${esc(urls.other)}">
<link rel="alternate" hreflang="x-default" href="${esc(origin + scenario.path)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Forge">
<meta property="og:title" content="${esc(copy.title)}">
<meta property="og:description" content="${esc(copy.description)}">
<meta property="og:url" content="${esc(urls.self)}">
<meta property="og:locale" content="${lang === 'en' ? 'en_US' : 'zh_CN'}">
<meta name="twitter:card" content="summary">
<style>${PAGE_CSS}</style>
<script type="application/ld+json">${scenarioJsonLd(copy, urls, scenario)}</script>
<script type="application/ld+json">${faqJsonLd(questions)}</script>
${analyticsSnippet(analyticsToken, { spa: false })}
</head>
<body>
<header class="site"><div class="wrap"><a class="brand" href="${SITE_ORIGIN}/">Forge</a><nav><a class="lang" href="${esc(urls.other)}" hreflang="${urls.otherLang}" lang="${esc(urls.otherLang)}">${esc(ui.langLabel)}</a> · <a class="lang" href="${GITHUB_URL}" rel="noopener">${esc(ui.nav)}</a></nav></div></header>
<main>
  <div class="wrap">
    <h1>${esc(copy.h1)}</h1>
    <p class="lead">${esc(copy.lead)}</p>

    <h2>${esc(ui.benefits)}</h2>
    <ul class="grid">${blocks(copy.benefits)}</ul>

    <h2>${esc(ui.steps)}</h2>
    <ol class="steps">${steps(copy.steps)}</ol>

    <h2>${esc(copy.useCases.heading)}</h2>
    <ul class="plain">${list(copy.useCases.items)}</ul>

${copy.notice ? `    <div class="notice"><h2>${esc(copy.notice.heading)}</h2><p>${esc(copy.notice.body)}</p></div>\n` : ''}    <h2>${esc(copy.showcaseHeading)}</h2>
    <ul class="cases">${caseCards}</ul>

    <h2>${esc(ui.faqHeading)}</h2>
${faq}

    <section class="cta">
      <h2>${esc(ui.ctaTitle)}</h2>
      <p>${esc(ui.ctaBody)}</p>
      <p><a class="btn" href="${esc(tryUrl(scenario.id))}">${esc(ui.ctaButton)}</a></p>
    </section>
  </div>
</main>
<footer class="site"><div class="wrap"><a href="${SITE_ORIGIN}/">Forge</a><a href="${GITHUB_URL}" rel="noopener">GitHub</a><br>${esc(ui.footer)}</div></footer>
</body>
</html>`
}

// ─────────────────────────── 路由 ───────────────────────────

/** 响应头:三个文本文件与场景页都允许缓存一小时;场景页本身由 c.html 设置 text/html */
const TEXT_HEADERS: HeadersInit = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }
const XML_HEADERS: HeadersInit = { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }

/** 场景页:英文 /<scenario>,中文 /zh/<scenario>。每个路径显式注册,排在下面的变体重定向之前。 */
for (const scenario of SCENARIOS) {
  for (const lang of ['en', 'zh'] as const) {
    app.get(lang === 'en' ? scenario.path : scenario.zhPath, (c) => {
      const token = c.env.WEB_ANALYTICS_TOKEN
      for (const [k, v] of Object.entries(robotsHeaders(c.env))) c.header(k, v)
      return c.html(renderScenario(scenario[lang], scenario, lang, canonicalOrigin(c.env), token))
    })
  }
}

/** 规范地址之外的大小写 / 末尾斜杠变体(/AI-Website-Builder、/ai-website-builder/)不出页面,
 *  而是 301 到规范地址 —— 同一页只保留一个地址,避免搜索引擎把它当成重复内容。
 *  排在精确路由之后:精确地址已被上面接走,这里只会看到变体和「完全无关的路径」;
 *  后者调用 next() 原样交给后面的路由(SPA 兜底、serveRoutes)。 */
app.get('*', (c, next) => {
  const hit = findScenario(c.req.path)
  if (!hit) return next()
  const target = hit.lang === 'en' ? hit.scenario.path : hit.scenario.zhPath
  return c.redirect(canonicalOrigin(c.env) + target, 301)
})

app.get('/robots.txt', (c) => {
  const origin = canonicalOrigin(c.env)
  const body = [
    'User-agent: *',
    'Allow: /',
    '',
    '# Platform API and internal endpoints carry no public content.',
    'Disallow: /api/',
    'Disallow: /internal/',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n')
  return new Response(body, { headers: { ...TEXT_HEADERS, ...robotsHeaders(c.env) } })
})

app.get('/sitemap.xml', (c) => {
  const origin = canonicalOrigin(c.env)
  const alt = (lang: string, path: string) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${esc(origin + path)}" />`
  const home = [
    '  <url>',
    `    <loc>${esc(origin)}/</loc>`,
    `    <lastmod>${LASTMOD}</lastmod>`,
    alt('en', '/'),
    alt('zh-CN', '/'),
    alt('x-default', '/'),
    '  </url>',
  ].join('\n')
  // 每个场景页列出中英两个地址,互相声明 hreflang;x-default 指向英文版
  const pages = SCENARIOS.map((s) =>
    [
      '  <url>',
      `    <loc>${esc(origin + s.path)}</loc>`,
      `    <lastmod>${LASTMOD}</lastmod>`,
      alt('en', s.path),
      alt('zh-CN', s.zhPath),
      alt('x-default', s.path),
      '  </url>',
      '  <url>',
      `    <loc>${esc(origin + s.zhPath)}</loc>`,
      `    <lastmod>${LASTMOD}</lastmod>`,
      alt('en', s.path),
      alt('zh-CN', s.zhPath),
      alt('x-default', s.path),
      '  </url>',
    ].join('\n'),
  )
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    home,
    ...pages,
    '</urlset>',
    '',
  ].join('\n')
  // 每次被请求时向 IndexNow 提交站点地图里的全部地址(Bing / Yandex 更快来抓取新页面)。
  // 函数内部按生产 Host 判断、并按 Worker 实例限频(6 小时一次);staging 与本地不会真的发请求。
  // 提交放到后台执行(waitUntil),不拖慢这个响应;提交函数自身永不抛出,这里再兜一层,
  // 保证 sitemap.xml 的响应在任何情况下都不受 IndexNow 影响。
  const urls = [`${origin}/`, ...SCENARIOS.flatMap((s) => [origin + s.path, origin + s.zhPath])]
  const submit = submitToIndexNow(c.env, c.req.header('host') || '', urls).catch((err) => {
    console.warn('[indexnow] unexpected error', err instanceof Error ? err.message : String(err))
  })
  if (c.executionCtx) c.executionCtx.waitUntil(submit)
  else submit.catch(() => {})
  return new Response(xml, { headers: { ...XML_HEADERS, ...robotsHeaders(c.env) } })
})

app.get('/llms.txt', (c) => {
  const origin = canonicalOrigin(c.env)
  const cases = Object.values(SHOWCASE).map((r) => `- ${r.nameEn === r.name ? r.nameEn : `${r.nameEn} (${r.name})`}: ${caseUrl(origin, r.slug)}`)
  const uses = SCENARIOS.map((s) => `- [${s.en.title.replace(/ \| Forge$/, '')}](${origin}${s.path})`)
  const body = [
    '# Forge',
    '',
    '> Forge is an AI website builder. Describe the site you want in one sentence and it plans the pages, designs them and writes the code, giving you a working site you can publish in minutes.',
    '',
    'Forge gives you the full source code of every site. You can read it, edit it by hand, or keep changing the site in plain language after it is live. Each site can be published to a free subdomain, and a domain you own can be connected later.',
    '',
    'Key links:',
    `- [Website](${origin}/): sign up and start building`,
    `- [Source code](${GITHUB_URL}): public repository`,
    `- [Pricing](${origin}/pricing): credits and monthly plans`,
    '',
    'Free allowance and pricing:',
    '- Signing up gives you 5 credits. No credit card is required.',
    '- Each generation or edit costs 1 credit. A failed or stopped run is not charged.',
    '- One-time credit packs: 20 credits for $9, 60 credits for $25, 200 credits for $79.',
    '- Monthly plans: Plus, 50 credits per month for $19; Pro, 150 credits per month for $49.',
    '- Sites published from a free account show a small “Built with Forge” link in the corner of the page; it is removed once you have paid.',
    `- Current prices: ${origin}/api/billing/plans`,
    '',
    'Example sites built with Forge:',
    ...cases,
    '',
    'Use cases:',
    ...uses,
    '',
    'Licensing: Forge is source-available, not open source under the Open Source Initiative definition. The platform code is published under the PolyForm Noncommercial License 1.0.0 and may be used, studied and modified free of charge for non-commercial purposes. Commercial use, paid integrations and hosted services require a separate commercial licence. The template used for generated sites is Apache-2.0.',
    '',
  ].join('\n')
  return new Response(body, { headers: { ...TEXT_HEADERS, ...robotsHeaders(c.env) } })
})

export const seoRoutes = app
