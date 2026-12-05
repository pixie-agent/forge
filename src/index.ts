import { Hono } from 'hono'
import type { Env } from './types'
import { authRoutes } from './routes/auth'
import { projectRoutes } from './routes/projects'
import { projectConnectorRoutes } from './routes/projectConnectors'
import { domainRoutes } from './routes/domains'
import { connectionRoutes } from './routes/connections'
import { generateRoutes } from './routes/generate'
import { jobRoutes } from './routes/jobs'
import { billingRoutes } from './routes/billing'
import { internalRoutes } from './routes/internal'
import { adminRoutes } from './routes/admin'
import { showcaseRoutes } from './routes/showcase'
import { serveRoutes, serveSubdomain } from './routes/serve'
import { seoRoutes } from './routes/seo'
import { sweepJobs } from './lib/jobs'
import { injectAnalytics } from './lib/analytics'

// Durable Object(每项目 × 每环境的 SQLite 库)必须从入口模块导出
export { ProjectDb } from './lib/projectDb'

const app = new Hono<{ Bindings: Env }>()

/**
 * 项目子域名入口(<slug>.app.1forgen.site):必须在所有平台路由之前。
 * Host 命中平台子域名后缀时由 serveSubdomain 全权处理(含未命中 slug 的中性 404);
 * 返回 null 表示是平台域名本身,继续走下面的平台路由。
 * 注意:Hono 中间件里直接 return 一个 Response 不会成为响应,必须赋给 c.res。
 */
app.use('*', async (c, next) => {
  const hit = await serveSubdomain(c)
  if (hit) {
    c.res = hit
    return
  }
  await next()
})

app.route('/api/auth', authRoutes)
app.route('/api/projects', projectRoutes)
// 项目级连接器(与 projectRoutes 并列挂在同一前缀:GET/PUT/DELETE /api/projects/:id/connectors)
app.route('/api/projects', projectConnectorRoutes)
// 自定义域名(与 connectors 并列挂在同一前缀:GET/POST /api/projects/:id/domains,DELETE /api/projects/:id/domains/:domainId)
app.route('/api/projects', domainRoutes)
app.route('/api/projects', generateRoutes)
app.route('/api/jobs', jobRoutes)
// 计费:价目表(公开)、账户摘要、Creem 结账与 webhook
app.route('/api/billing', billingRoutes)
// 连接器 · 账号级(授权跳转与回调)
app.route('/api/connections', connectionRoutes)
// 管理后台(独立口令鉴权):跨用户查看产物、用户、模型与用量
app.route('/api/admin', adminRoutes)
// 首页精选案例:公开只读列表 + 登录用户克隆(见 docs/FORGE2.md §23)
app.route('/api/showcase', showcaseRoutes)
// 内部回调:Cloud Run agent 上报进度(X-Agent-Secret 保护,不对外)
app.route('/internal', internalRoutes)
// 给搜索引擎和 AI 工具读的页面:/robots.txt、/sitemap.xml、/llms.txt,以及 12 个场景页
// (6 类使用场景 × 中英)。正文由 Worker 直接生成,不依赖浏览器脚本。
// 必须注册在 SPA 兜底之前;路径是逐个显式注册的,不会接走 /s/、/p/、/api/ 等其它路由。
// 见 docs/FORGE2.md §29。
app.route('/', seoRoutes)
// 生成应用的对外服务:旧的 /s/:slug → 301 到子域名;草稿预览 /p/:token/*(含 /api 后端)。
// 项目子域名本身的入口在最上面的中间件里(serveSubdomain)。
app.route('/', serveRoutes)

/** 其余路径交给前端静态资源 + SPA 兜底;未命中的 /api/* 返回 JSON 404。
 *  返回 HTML 时注入 Cloudflare Web Analytics 的 beacon(令牌为空则原样返回,见 src/lib/analytics.ts)。
 *  assets.run_worker_first = true 之后所有请求都先进这里,所以静态文件也必须由这里原样转给 ASSETS
 * (以前静态文件在 Worker 之前就被截走,这条兜底从未被静态路径触发过);ASSETS 没有对应文件时
 * (SPA 前端路由如 /login,not_found_handling 默认 none → 404)才回退到 index.html。 */
app.get('*', async (c) => {
  if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/internal/')) return c.json({ error: '接口不存在' }, 404)
  const url = new URL(c.req.url)
  const token = c.env.WEB_ANALYTICS_TOKEN
  const asset = await c.env.ASSETS.fetch(new Request(url))
  // 直接命中的静态文件:只有 HTML(即首页 index.html)需要注入统计脚本,其它资源原样返回、不读取正文
  if (asset.status !== 404) return injectAnalytics(asset, token)
  // ASSETS 没有对应文件(SPA 前端路由如 /login)→ 回退到 index.html,同样注入
  return injectAnalytics(await c.env.ASSETS.fetch(new Request(new URL('/', url))), token)
})

app.onError((err, c) => {
  console.error(err)
  return c.json({ error: '服务器内部错误' }, 500)
})

export default {
  fetch: app.fetch,
  // cron 每分钟巡检:执行体(Cloud Run)心跳停摆或任务超龄则判死解锁,防止项目被 409 锁死
  scheduled: (event: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(sweepJobs(env))
  },
}