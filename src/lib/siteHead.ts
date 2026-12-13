/**
 * 用户站点对外可见性的三个纯函数(无任何运行时依赖,可被 node:test 直接导入;见 docs/FORGE2.md §32):
 *   1. `injectSiteHead`:给入口 HTML 补分享卡片(Open Graph / Twitter)与收录控制标签
 *   2. `robotsTxt` / `sitemapXml`:发布页的 robots.txt 与单页 sitemap.xml
 *   3. `isCrawlerUa`:粗略的爬虫 User-Agent 过滤(只用于访问计数,不用于任何权限判断)
 *
 * 背景(2026-12-03 生产实测):三个已发布站点的入口 HTML 只有 469–638 字节,og: 标签 0/3,
 * robots.txt / sitemap.xml 因为 SPA 兜底返回 200 + HTML —— 不执行 JS 的抓取器
 * (微信/Twitter/Slack 链接预览、搜索引擎)看到的站点等于不存在。
 */

/** 属性值转义(与 siteBadge.ts 同一套:值只会进双引号属性,不需要转义单引号) */
export function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** XML 文本转义(sitemap 的 <loc>) */
export function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 截断到 n 个码点(Array.from 按码点切,中文/emoji 不会被切成半个),超长加省略号 */
function clip(text: string, n: number): string {
  const chars = Array.from(text.trim())
  if (chars.length <= n) return text.trim()
  return `${chars.slice(0, n).join('')}…`
}

export interface SiteHeadOpts {
  /** 站点名(projects.name,同时用作 og:title / og:site_name) */
  title: string
  /** 一句话介绍(projects.description;没有就不输出 og:description 与 meta description) */
  description?: string | null
  /** 站点的规范地址(og:url / canonical / sitemap 的唯一条目) */
  url: string
  /** 不允许收录(草稿预览、staging):输出 noindex meta,且不给 canonical */
  noindex?: boolean
}

/**
 * 在 `<head>` 开标签后插入分享/收录标签。只做增量,不覆盖生成应用自己写的标签:
 *   - meta description:应用没有写(`name="description"`)才补一条
 *   - og:type / og:title / og:description / og:url / og:site_name、twitter:card=summary
 *   - canonical:仅在允许收录时输出(和 noindex 互斥,不同时出现)
 *   - robots noindex,noindex 时输出
 * 没有 <head>(极端的产物)时找 <html>,再不行就整段放在文档最前面 —— 标签总会有个落点。
 */
export function injectSiteHead(html: string, opts: SiteHeadOpts): string {
  const title = clip(opts.title || 'Untitled', 60)
  const description = opts.description ? clip(opts.description, 155) : ''
  const url = opts.url
  const lines: string[] = [
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${escapeAttr(title)}">`,
    `<meta property="og:title" content="${escapeAttr(title)}">`,
    ...(description ? [`<meta property="og:description" content="${escapeAttr(description)}">`] : []),
    ...(url ? [`<meta property="og:url" content="${escapeAttr(url)}">`] : []),
    '<meta name="twitter:card" content="summary">',
  ]
  if (description && !/<meta\s[^>]*name=["']description["']/i.test(html)) {
    lines.push(`<meta name="description" content="${escapeAttr(description)}">`)
  }
  if (opts.noindex) {
    lines.push('<meta name="robots" content="noindex, nofollow">')
  } else if (url) {
    lines.push(`<link rel="canonical" href="${escapeAttr(url)}">`)
  }

  const tags = lines.join('\n    ')
  const head = html.match(/<head(\s[^>]*)?>/i)
  if (head && head.index !== undefined) {
    const at = head.index + head[0].length
    return `${html.slice(0, at)}\n    ${tags}${html.slice(at)}`
  }
  const htmlTag = html.match(/<html(\s[^>]*)?>/i)
  if (htmlTag && htmlTag.index !== undefined) {
    const at = htmlTag.index + htmlTag[0].length
    return `${html.slice(0, at)}\n  <head>\n    ${tags}\n  </head>${html.slice(at)}`
  }
  return `${tags}\n${html}`
}

/** 发布页的 robots.txt:线上生产环境允许抓正文(但不给数据接口),其余(草稿、staging)整站禁止 */
export function robotsTxt(allow: boolean, sitemapUrl?: string): string {
  const lines = ['User-agent: *']
  if (allow) {
    // robots 协议按「最长匹配优先」:/api/ 下的路径命中更长的 Disallow,其余路径命中 Allow: /
    lines.push('Allow: /', 'Disallow: /api/')
    if (sitemapUrl) lines.push('', `Sitemap: ${sitemapUrl}`)
  } else {
    lines.push('Disallow: /')
  }
  return `${lines.join('\n')}\n`
}

/** 单页站点的 sitemap.xml:整站只有一个入口地址 */
export function sitemapXml(url: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    `  <url><loc>${escapeXml(url)}</loc></url>\n` +
    '</urlset>\n'
  )
}

/**
 * 粗略的爬虫判定(只用于访问计数):UA 为空或命中常见抓取/预览器的关键词就算爬虫。
 * 刻意宽松 —— 统计想要的是「大概有多少真人来访」,宁可少计也不把预览器抓取当成访问。
 */
const CRAWLER_UA_RE =
  /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|facebookexternalhit|twitterbot|slackbot|whatsapp|telegram|embedly/i

export function isCrawlerUa(ua: string | undefined | null): boolean {
  return !ua || CRAWLER_UA_RE.test(ua)
}
