/**
 * 生成应用的对外服务:
 *   <slug>.app.1forgen.site/*   发布页(env=live):服务线上版本(published_version)的构建产物,并挂载后端数据 API
 *   /s/:slug/*                  旧的路径式发布地址 → 301 到对应的子域名(保留子路径与 query)
 *   /p/:token/*                 草稿预览(env=draft):用签发的 HMAC 令牌定位项目+版本,无需 cookie
 * 产物本体在 R2;入口 HTML 注入 window.__FORGE_API_BASE__ 指向同源 /api 子路径。
 * The HTML of live pages (env=live) may additionally end with the "Built with Forge" link — depending on the
 * switch, whether the owner has ever paid and whether the project was published after the feature shipped
 * (src/lib/siteBadge.ts). Draft previews never carry it.
 * 对外可见性(docs/FORGE2.md §32):live 页面补 Open Graph 分享标签与 canonical,提供 robots.txt /
 * sitemap.xml / IndexNow 密钥文件;生产环境的入口渲染按 UTC 天计数访问。草稿预览与 staging 整站 noindex。
 */

import { Hono } from 'hono'
import type { Context } from 'hono'
import type { ArtifactManifest, Env } from '../types'
import { CORS_HEADERS, handleAppApi } from '../lib/appdata'
import { artifactPrefix, contentTypeFor, injectRuntime, normalizeAssetPath, verifyPreviewToken } from '../lib/artifacts'
import { parseLang, type Lang } from '../lib/i18n'
import { publicConfig } from '../lib/connectors/store'
import { injectSiteBadge, siteBadgeDue, siteBadgeEnabled, siteBadgeUrl } from '../lib/siteBadge'
import { injectSiteHead, isCrawlerUa, robotsTxt, sitemapXml } from '../lib/siteHead'
import { submitSiteToIndexNow } from '../lib/indexnow'
import { publicSiteUrl, slugFromHost } from '../lib/slug'
import { hostFromHeader, projectByDomain } from '../lib/domains'

const app = new Hono<{ Bindings: Env }>()

const SANDBOX_CSP = 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-popups-to-escape-sandbox'

// 入口以 CSP sandbox 下发(无 allow-same-origin → opaque origin),页面自身发起的资源请求都是跨域:
// Vite 产物用 <script type="module" crossorigin> / <link crossorigin>,必须带 ACAO 才能加载,否则白屏。
const ASSET_CORS: Record<string, string> = { 'Access-Control-Allow-Origin': '*' }

async function manifestOf(env: Env, projectId: string, versionNo: number): Promise<ArtifactManifest | null> {
  const row = await env.DB
    .prepare('SELECT manifest_json FROM versions WHERE project_id = ? AND version_no = ?')
    .bind(projectId, versionNo)
    .first<{ manifest_json: string }>()
  if (!row) return null
  try {
    return JSON.parse(row.manifest_json) as ArtifactManifest
  } catch {
    return null
  }
}

/** 发布页(线上、生产环境)入口渲染时的访问计数:每个 UTC 天一行,冲突即自增;失败静默(缺一天不值得打扰任何人) */
async function recordVisit(env: Env, projectId: string): Promise<void> {
  try {
    const day = new Date().toISOString().slice(0, 10)
    await env.DB
      .prepare('INSERT INTO project_visits (project_id, day, n) VALUES (?, ?, 1) ON CONFLICT(project_id, day) DO UPDATE SET n = n + 1')
      .bind(projectId, day)
      .run()
  } catch (err) {
    console.warn('[site-visits] record failed', err instanceof Error ? err.message : String(err))
  }
}

/**
 * 服务某个版本:subpath 为空或含扩展名 → 静态产物;以 api/ 开头 → 后端数据 API。
 * `site` 是对外可见性信息(docs/FORGE2.md §32):`url` 用于分享卡片/canonical/sitemap,
 * `description` 用于 og:description;草稿预览没有这些,传 undefined 即可(只补 noindex)。
 */
async function serve(
  c: Context<{ Bindings: Env }>,
  projectId: string,
  versionNo: number,
  dataEnv: 'draft' | 'live',
  apiBase: string,
  subpath: string,
  title?: string | null,
  lang: Lang = 'zh',
  site?: { url: string; description?: string | null }
): Promise<Response> {
  const env = c.env
  if (subpath.startsWith('api/') || subpath === 'api') {
    if (c.req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS })
    return handleAppApi(env, projectId, dataEnv, subpath.slice(4), c.req.raw, c.executionCtx)
  }

  // 收录控制(docs/FORGE2.md §32):草稿预览与 staging 整站 noindex;生产 live 站点才允许抓取
  const noindex = dataEnv === 'draft' || !!env.ENVIRONMENT
  const noindexHeaders: Record<string, string> = noindex ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}

  // 站点自己的 robots.txt / sitemap.xml / IndexNow 密钥文件(不查 manifest,发布状态在上游已确认):
  // 之前这些路径被 SPA 兜底接住、返回 200 + HTML,不执行 JS 的抓取器看到的站点等于不存在。
  if (dataEnv === 'live') {
    const key = env.INDEXNOW_KEY
    // 密钥文件只在生产 live 站点下发(staging 不给搜索引擎留所有权证明)
    if (key && !noindex && subpath === `${key}.txt`) {
      return c.text(key, 200, { 'Content-Type': 'text/plain; charset=utf-8' })
    }
    const siteUrl = site?.url || ''
    if (subpath === 'robots.txt') {
      // staging 的 live 站点也整站禁止(与平台 seo.ts 的 staging robots 同一口径)
      const sitemap = !noindex && siteUrl ? `${siteUrl}sitemap.xml` : undefined
      return new Response(robotsTxt(!noindex, sitemap), {
        headers: { 'Content-Type': 'text/plain; charset=utf-8', ...noindexHeaders },
      })
    }
    if (subpath === 'sitemap.xml' && siteUrl) {
      // 单页 sitemap;生产环境顺手向 IndexNow 提交一次(6h 限频,见 indexnow.ts)
      if (c.executionCtx && !noindex) {
        c.executionCtx.waitUntil(submitSiteToIndexNow(env, new URL(siteUrl).hostname, siteUrl))
      }
      return new Response(sitemapXml(siteUrl), {
        headers: { 'Content-Type': 'application/xml; charset=utf-8', ...noindexHeaders },
      })
    }
  }

  const manifest = await manifestOf(env, projectId, versionNo)
  if (!manifest) return c.text('404 Not Found', 404)
  const prefix = artifactPrefix(projectId, versionNo)
  const entry = manifest.entry || 'index.html'

  const clean = normalizeAssetPath(subpath)
  if (clean === null) return c.text('404 Not Found', 404)

  // 连接器的 public 配置(仅非密值)按「项目 × 环境」取;同一请求内只查一次,只在渲染 HTML 时用得上
  let connectorsPromise: Promise<Record<string, Record<string, string>>> | null = null
  const connectors = () => (connectorsPromise ??= publicConfig(env, projectId, dataEnv))

  // "Built with Forge" link (src/lib/siteBadge.ts): only ever added to the HTML of live pages.
  // Eligibility (switch on, published since the feature shipped, owner never paid) is looked up at most once per
  // request; draft previews and static assets never trigger it. The link points at the platform's own origin
  // (PUBLIC_BASE_URL, different per environment); when it is not configured the badge is skipped rather than
  // pointing back at the site itself.
  const platformOrigin = env.PUBLIC_BASE_URL ? new URL(env.PUBLIC_BASE_URL).origin : ''
  let badgePromise: Promise<boolean> | null = null
  const badge = (): Promise<boolean> =>
    (badgePromise ??=
      dataEnv === 'live' && platformOrigin && siteBadgeEnabled(env) ? siteBadgeDue(env.DB, projectId) : Promise.resolve(false))
  const withBadge = (html: string, due: boolean): string =>
    due ? injectSiteBadge(html, siteBadgeUrl(platformOrigin)) : html

  // 分享/收录标签(og: / twitter: / canonical / noindex)只加在 HTML 上;站点信息缺失时至少保证 noindex
  const withHead = (html: string): string =>
    site || noindex
      ? injectSiteHead(html, { title: title || 'Untitled', description: site?.description, url: site?.url ?? '', noindex })
      : html

  // 生产环境的 live 入口渲染记一次访问(粗略过滤爬虫;staging/草稿不计)
  const countVisit = (): void => {
    if (dataEnv === 'live' && !noindex && c.executionCtx && !isCrawlerUa(c.req.header('user-agent'))) {
      c.executionCtx.waitUntil(recordVisit(env, projectId))
    }
  }

  const renderEntry = async (): Promise<Response | null> => {
    // The eligibility query runs alongside the R2 read, so the page does not wait for an extra round trip
    const [obj, due] = await Promise.all([env.ARTIFACTS.get(prefix + entry), badge()])
    if (!obj) return null
    const html = withHead(injectRuntime(await obj.text(), apiBase, dataEnv, title, await connectors(), lang))
    countVisit()
    return new Response(withBadge(html, due), {
      headers: {
        ...ASSET_CORS,
        ...noindexHeaders,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': SANDBOX_CSP,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    })
  }

  if (clean === '' || clean === entry) return (await renderEntry()) ?? c.text('404 Not Found', 404)

  const obj = await env.ARTIFACTS.get(prefix + clean)
  if (obj) {
    const isHtml = contentTypeFor(clean).startsWith('text/html')
    const body = isHtml
      ? withBadge(withHead(injectRuntime(await obj.text(), apiBase, dataEnv, title, await connectors(), lang)), await badge())
      : obj.body
    return new Response(body, {
      headers: {
        ...ASSET_CORS,
        ...(isHtml ? noindexHeaders : {}),
        'Content-Type': contentTypeFor(clean),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': clean.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-store',
      },
    })
  }
  // SPA 兜底:未命中的路径回退到入口(生成应用用 hash 路由时通常用不到)
  return (await renderEntry()) ?? c.text('404 Not Found', 404)
}

/**
 * 项目站点入口,按 Host 头分流,由 src/index.ts 在所有平台路由之前调用:
 *   1) <slug>.<平台域名>          → 平台子域名(slug.ts),仅 published 的项目
 *   2) 用户自己的域名(自定义域名) → project_domains(domains.ts),仅 Cloudflare 侧 active 的行
 * 返回 null 表示这个 Host 两种都不是(平台域名本身、workers.dev、本地),交给平台路由继续处理。
 * 命中了但项目不存在 / 未发布 / 未就绪:返回中性 404,不落到平台 SPA
 * (否则会在用户域名上渲染出平台首页)。
 */
export async function serveSubdomain(c: Context<{ Bindings: Env }>): Promise<Response | null> {
  const host = c.req.header('host') || ''
  const slug = slugFromHost(host, c.env.PUBLIC_BASE_URL)
  if (slug) {
    const row = await c.env.DB
      .prepare("SELECT id, published_version, name, description FROM projects WHERE slug = ? AND status = 'published'")
      .bind(slug)
      .first<{ id: string; published_version: number; name: string; description: string | null }>()
    if (!row || row.published_version < 1) return c.text('404 Not Found', 404)
    const site = { url: `https://${hostFromHeader(host)}/`, description: row.description ?? '' }
    return serve(c, row.id, row.published_version, 'live', '/api', c.req.path.replace(/^\/+/, ''), row.name, 'zh', site)
  }
  // 自定义域名:只有 Host 不是平台自身域名时才查表(平台域名 / workers.dev 走平台路由,不打这次 DB)
  const platformHost = c.env.PUBLIC_BASE_URL ? new URL(c.env.PUBLIC_BASE_URL).hostname.toLowerCase() : ''
  if (!platformHost || host.toLowerCase() === platformHost || host.toLowerCase().endsWith('.workers.dev')) return null
  const domain = await projectByDomain(c.env.DB, hostFromHeader(host))
  // 不是任何项目的域名 → 平台路由;是但未就绪 / 未发布 → 中性 404(不能把平台首页渲染到用户域名上)
  if (domain.kind === 'not_found') return null
  if (domain.kind === 'not_ready') return c.text('404 Not Found', 404)
  const site = { url: `https://${hostFromHeader(host)}/`, description: domain.description }
  return serve(c, domain.projectId, domain.publishedVersion, 'live', '/api', c.req.path.replace(/^\/+/, ''), domain.name, 'zh', site)
}

/** 旧的路径式发布地址:/s/:slug 与 /s/:slug/(...)→ 301 到 <slug>.<平台域名>/(...),保留子路径与 query。
 *  已发布的旧链接因此仍可用(wrangler.jsonc 里 workers_dev 的注释专门提醒过这一点)。 */
app.get('/s/:slug', (c) => redirectLegacy(c, '/', c.req.param('slug')))
app.all('/s/:slug/*', (c) => {
  const slug = c.req.param('slug')
  return redirectLegacy(c, c.req.path.slice(`/s/${slug}`.length), slug)
})
function redirectLegacy(c: Context<{ Bindings: Env }>, rest: string, rawSlug: string): Response {
  const target = new URL(publicSiteUrl(rawSlug.toLowerCase(), c.env.PUBLIC_BASE_URL) + rest)
  target.search = new URL(c.req.url).search
  return c.redirect(target.toString(), 301)
}

/** 草稿预览:HMAC 令牌 → 项目+版本(同样 all,支持预览环境里的数据写入) */
app.get('/p/:token', (c) => c.redirect(`${c.req.path}/`, 301))
app.all('/p/:token/*', async (c) => {
  const token = c.req.param('token')
  const loc = await verifyPreviewToken(c.env, token)
  if (!loc) return c.text('404 Not Found', 404)
  const name = await c.env.DB
    .prepare('SELECT name, description FROM projects WHERE id = ?')
    .bind(loc.projectId)
    .first<{ name: string; description: string | null }>()
  const subpath = c.req.path.slice(`/p/${token}/`.length)
  // 预览页的平台角标按预览者的界面语言渲染(前端在 iframe 的 URL 上带 ?lang=)
  const lang = parseLang(c.req.query('lang'), 'zh')
  // 预览永远 noindex(serve() 按 dataEnv 判定);站点信息给名字与描述,但 url 留空(不输出 og:url/canonical)
  const site = { url: '', description: name?.description ?? '' }
  return serve(c, loc.projectId, loc.versionNo, 'draft', `/p/${token}/api`, subpath, name?.name, lang, site)
})

export const serveRoutes = app