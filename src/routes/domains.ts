/**
 * 自定义域名管理接口(挂在 /api/projects/:id/domains,与 connectors 并列)。
 *   GET    列出项目的域名(未就绪的行顺手从 Cloudflare 刷新一次状态,前端据此轮询)
 *   POST   添加域名:校验 → 本地占位 → 调 Cloudflare 建 custom hostname → 把验证记录写回
 *   DELETE 解绑:删 Cloudflare 侧 + 本地行
 *   POST …/:domainId/refresh  强制 Cloudflare 立即重新校验(PATCH custom hostname),用户点「刷新状态」时调用
 *
 * 域名归属校验在本表:一个 hostname 只能属于一个项目(全局 UNIQUE),不是「每个用户各自唯一」。
 * Cloudflare 那边同样 zone 内唯一,所以重复添加会在 API 层被拒;本地先查一次是为了给出明确的错误码。
 */

import { Hono } from 'hono'
import type { Context } from 'hono'
import type { AppEnv } from '../types'
import { requireUser } from '../lib/auth'
import { logEvent } from '../lib/events'
import { recheckDomain, refreshDomain } from '../lib/domains'
import { activePlan } from '../lib/subscription'
import { CF_ERR, createCustomHostname, deleteCustomHostname, isHostnameRejected, normalizeHostname, SaasError, toView, validateHostname, type SaaSRow } from '../lib/saas'

const app = new Hono<AppEnv>()
app.use('*', requireUser)

async function ownedProject(c: Context<AppEnv>, id: string): Promise<{ id: string; status: string } | null> {
  return c.env.DB
    .prepare('SELECT id, status FROM projects WHERE id = ? AND user_id = ?')
    .bind(id, c.get('user').id)
    .first<{ id: string; status: string }>()
}

/** 功能未开通(token / zone 未配置):统一返回,前端显示「未开通」而不是报错 */
function saasReady(c: Context<AppEnv>): boolean {
  return Boolean(c.env.CF_SAAS_TOKEN && c.env.CF_SAAS_ZONE_ID && c.env.CF_SAAS_CNAME_TARGET)
}

app.get('/:id/domains', async (c) => {
  const project = await ownedProject(c, c.req.param('id'))
  if (!project) return c.json({ error: '项目不存在' }, 404)
  const { results } = await c.env.DB
    .prepare("SELECT * FROM project_domains WHERE project_id = ? AND status != 'deleted' ORDER BY created_at")
    .bind(project.id)
    .all<SaaSRow>()
  const cnameTarget = c.env.CF_SAAS_CNAME_TARGET ?? ''
  // 只对未就绪的行刷新(active 且 ssl active 的已稳定,不必每次都打 Cloudflare)
  const views = await Promise.all(
    results.map(async (row) => {
      const settled = row.status === 'active' && row.ssl_status === 'active'
      return toView(settled || !saasReady(c) ? row : await refreshDomain(c.env, row), cnameTarget)
    }),
  )
  return c.json({ domains: views, configured: saasReady(c), cnameTarget, planRequired: (await activePlan(c.env.DB, c.get('user').id)) === null })
})

app.post('/:id/domains', async (c) => {
  const project = await ownedProject(c, c.req.param('id'))
  if (!project) return c.json({ error: '项目不存在' }, 404)
  if (!saasReady(c)) return c.json({ code: 'domain.notConfigured' }, 503)
  const body = await c.req.json<{ hostname?: string }>().catch(() => ({}) as { hostname?: string })
  const hostname = normalizeHostname(String(body.hostname ?? ''))
  const invalid = validateHostname(hostname)
  if (invalid) return c.json({ code: `domain.${invalid}` }, 400)
  // 付费功能:只对有活跃订阅的用户开放。服务端是真正的门,前端的「付费」标识只是展示;
  // 已绑定的域名不在这里收回(用户退订后存量继续可用,直到主动解绑 —— 避免线上站点突然 404)。
  if (!(await activePlan(c.env.DB, c.get('user').id))) return c.json({ code: 'domain.planRequired' }, 402)

  // 本地已被别的项目占用(含本项目自己的另一条)
  const existing = await c.env.DB.prepare('SELECT id, project_id FROM project_domains WHERE hostname = ?').bind(hostname).first<{ id: string; project_id: string }>()
  if (existing) {
    if (existing.project_id === project.id) return c.json({ code: 'domain.duplicate' }, 409)
    return c.json({ code: 'domain.taken' }, 409)
  }

  const id = crypto.randomUUID()
  try {
    const snap = await createCustomHostname(c.env.CF_SAAS_TOKEN!, c.env.CF_SAAS_ZONE_ID!, hostname)
    await c.env.DB
      .prepare(
        "INSERT INTO project_domains (id, project_id, user_id, hostname, cf_id, status, ssl_status, verification_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        id,
        project.id,
        c.get('user').id,
        hostname,
        snap.id,
        snap.status,
        snap.ssl?.status ?? 'pending',
        JSON.stringify({ ownership_verification: snap.ownership_verification, ownership_verification_http: snap.ownership_verification_http, ssl: snap.ssl }),
      )
      .run()
    await logEvent(c.env.DB, c.get('user').id, 'domain_add', { projectId: project.id, hostname })
    const saved: SaaSRow = {
      id,
      project_id: project.id,
      user_id: c.get('user').id,
      hostname,
      cf_id: snap.id,
      status: snap.status,
      ssl_status: snap.ssl?.status ?? 'pending',
      verification_json: JSON.stringify({ ownership_verification: snap.ownership_verification, ownership_verification_http: snap.ownership_verification_http, ssl: snap.ssl }),
      created_at: '',
      updated_at: '',
    }
    return c.json({ domain: toView(saved, c.env.CF_SAAS_CNAME_TARGET!) }, 201)
  } catch (err) {
    if (err instanceof SaasError) {
      // 错误码来自 Cloudflare 官方表(见 src/lib/saas.ts 的 CF_ERR / isHostnameRejected)
      if (err.cfCode === CF_ERR.DUPLICATE) return c.json({ code: 'domain.taken' }, 409)
      if (isHostnameRejected(err.cfCode)) return c.json({ code: 'domain.invalid' }, 400)
      if (err.cfCode === CF_ERR.NO_QUOTA || err.cfCode === CF_ERR.QUOTA_EXCEEDED) return c.json({ code: 'domain.notConfigured' }, 503)
    }
    console.error('[domains] create custom hostname failed:', err)
    throw err
  }
})

app.delete('/:id/domains/:domainId', async (c) => {
  const project = await ownedProject(c, c.req.param('id'))
  if (!project) return c.json({ error: '项目不存在' }, 404)
  const row = await c.env.DB
    .prepare('SELECT * FROM project_domains WHERE id = ? AND project_id = ?')
    .bind(c.req.param('domainId'), project.id)
    .first<SaaSRow>()
  if (!row) return c.json({ error: '域名不存在' }, 404)
  if (c.env.CF_SAAS_TOKEN && c.env.CF_SAAS_ZONE_ID && row.cf_id) {
    try {
      await deleteCustomHostname(c.env.CF_SAAS_TOKEN, c.env.CF_SAAS_ZONE_ID, row.cf_id)
    } catch (err) {
      // Cloudflare 侧已经不在了:本地照样删掉,不要把用户卡住
      if (!(err instanceof SaasError && err.cfCode === CF_ERR.NOT_FOUND)) throw err
    }
  }
  await c.env.DB.prepare('DELETE FROM project_domains WHERE id = ?').bind(row.id).run()
  await logEvent(c.env.DB, c.get('user').id, 'domain_remove', { projectId: project.id, hostname: row.hostname })
  return c.json({ ok: true })
})

/**
 * 强制 recheck 的速率保护:每个域名至少间隔 10 秒才能再 PATCH 一次。
 * 以进程内存记「上次强制 recheck 的时刻」,而不是看 project_domains.updated_at ——
 * 后者会被 10 秒一次的状态轮询(验证记录 / 状态变化)和创建时刻刷新,
 * 既会让刚添加的域名头 10 秒点不了,也会在轮询改动状态时被绕过。
 * 每个 Worker isolate 各自一份;多 isolate 之间最多各放行一次,对 Cloudflare 的限额来说足够。
 */
const RECHECK_MIN_INTERVAL_MS = 10_000
const lastRecheckAt = new Map<string, number>()

app.post('/:id/domains/:domainId/refresh', async (c) => {
  const project = await ownedProject(c, c.req.param('id'))
  if (!project) return c.json({ error: '项目不存在' }, 404)
  const row = await c.env.DB
    .prepare('SELECT * FROM project_domains WHERE id = ? AND project_id = ?')
    .bind(c.req.param('domainId'), project.id)
    .first<SaaSRow>()
  if (!row) return c.json({ error: '域名不存在' }, 404)
  if (!saasReady(c)) return c.json({ code: 'domain.notConfigured' }, 503)

  // 已生效的域名没必要再 PATCH(证书续期等由 Cloudflare 自己处理)
  const settled = row.status === 'active' && row.ssl_status === 'active'
  if (settled) {
    return c.json({ domain: toView(row, c.env.CF_SAAS_CNAME_TARGET ?? '') })
  }

  const now = Date.now()
  const last = lastRecheckAt.get(row.id) ?? 0
  if (now - last < RECHECK_MIN_INTERVAL_MS) {
    return c.json({ code: 'err.tooFrequent' }, 429)
  }
  // 先占位再请求:并发的两次点击只有一次能打到 Cloudflare
  lastRecheckAt.set(row.id, now)

  const refreshed = await recheckDomain(c.env, row)
  return c.json({ domain: toView(refreshed, c.env.CF_SAAS_CNAME_TARGET ?? '') })
})

export const domainRoutes = app
