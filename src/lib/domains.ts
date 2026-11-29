/**
 * 自定义域名的运行时解析:Host 头 → project_domains → 项目。
 * 与 src/lib/slug.ts(平台子域名 <slug>.app.1forgen.site)并列,两者都由 src/routes/serve.ts 的同一个入口调用。
 *
 * 这里做「查表」和「状态刷新」;Cloudflare custom hostname 的增删在 src/lib/saas.ts。
 */

import type { Env } from '../types'
import { getCustomHostname, SaasError, type SaaSRow } from './saas'

/** Host 头规范化:小写、去端口、去末尾点 */
export function hostFromHeader(host: string): string {
  return host.toLowerCase().split(':')[0].replace(/\.$/, '')
}

/**
 * 按自定义域名定位项目。三种结果:
 *   - { kind: 'not_found' }:这个 Host 不是任何项目的自定义域名 → 调用方应交给平台路由
 *   - { kind: 'not_ready' }   :是某个项目的域名,但 Cloudflare 侧未 active / 项目未发布 → 调用方应返回中性 404
 *   - { kind: 'ok', ... }     :正常服务
 * 只有 Cloudflare 侧 status=active(所有权已验证、流量已切到本 zone)的才服务。
 * ssl_status 不作为门槛:证书签发中时 Cloudflare 边缘会自己兜底 TLS,HTTP 层照常服务。
 */
export async function projectByDomain(
  db: D1Database,
  hostname: string,
): Promise<{ kind: 'not_found' } | { kind: 'not_ready' } | { kind: 'ok'; projectId: string; name: string; publishedVersion: number }> {
  const row = await db
    .prepare(
      `SELECT d.status AS domain_status, d.project_id, p.name, p.published_version, p.status AS project_status
         FROM project_domains d LEFT JOIN projects p ON p.id = d.project_id
        WHERE d.hostname = ?`,
    )
    .bind(hostname)
    .first<{ domain_status: string; project_id: string; name: string | null; published_version: number | null; project_status: string | null }>()
  if (!row) return { kind: 'not_found' }
  if (row.domain_status !== 'active' || row.project_status !== 'published' || !row.published_version) return { kind: 'not_ready' }
  return { kind: 'ok', projectId: row.project_id, name: row.name ?? '', publishedVersion: row.published_version }
}

/** Cloudflare 侧「这个 custom hostname 不存在」的错误码(1100 = hostname not found,7003 = 已删除) */
function isGone(err: unknown): boolean {
  return err instanceof SaasError && (err.cfCode === 1100 || err.cfCode === 7003)
}

/**
 * 从 Cloudflare 刷新一行域名的状态(ownership + ssl),把最新的验证记录写回 verification_json。
 * 列出域名时对未就绪的行调用;Cloudflare 侧已不存在时本地标记 deleted 并返回。
 * token 未配置时原样返回(功能未开通,不做网络调用)。
 */
export async function refreshDomain(env: Env, row: SaaSRow): Promise<SaaSRow> {
  if (!env.CF_SAAS_TOKEN || !env.CF_SAAS_ZONE_ID || !row.cf_id) return row
  let snap
  try {
    snap = await getCustomHostname(env.CF_SAAS_TOKEN, env.CF_SAAS_ZONE_ID, row.cf_id)
  } catch (err) {
    if (isGone(err)) {
      await env.DB.prepare("UPDATE project_domains SET status = 'deleted', updated_at = datetime('now') WHERE id = ?").bind(row.id).run()
      return { ...row, status: 'deleted' }
    }
    throw err
  }
  const verification = {
    ownership_verification: snap.ownership_verification,
    ownership_verification_http: snap.ownership_verification_http,
    ssl: snap.ssl,
  }
  const verification_json = JSON.stringify(verification)
  const status = snap.status
  const ssl_status = snap.ssl?.status ?? 'pending'
  if (status !== row.status || ssl_status !== row.ssl_status || verification_json !== row.verification_json) {
    await env.DB
      .prepare("UPDATE project_domains SET status = ?, ssl_status = ?, verification_json = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(status, ssl_status, verification_json, row.id)
      .run()
  }
  return { ...row, status, ssl_status, verification_json }
}
