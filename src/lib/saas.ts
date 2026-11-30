/**
 * Cloudflare for SaaS(自定义域名)客户端:每个用户域名对应 Cloudflare 的一个 custom hostname。
 *
 * 流量路径:用户域名 CNAME → CF_SAAS_CNAME_TARGET(customers.1forgen.site,zone 里一条代理 CNAME)
 *   → 进入 1forgen.site zone → 命中 zone 级通配 route(wrangler.jsonc 的 "*" / "*" 模式)→ 本 Worker
 *   → 按 Host 头查 project_domains(src/lib/domains.ts)定位项目。
 * 用户域名是任意的,route 按请求 Host 匹配,所以只能用 zone 级通配 route 兜住;没有它 Cloudflare 会去连
 * fallback origin(100::)→ 522。route 匹配到的请求由 Worker 直接处理,所以不需要真实源站。
 *
 * 认证:Worker secret `CF_SAAS_TOKEN`,zone 级 `Zone → SSL and Certificates → Edit` 权限即可;
 *   未配置时所有接口返回 saasNotConfigured,前端显示「未开通」,不影响其他功能。
 * 环境差异:prod / staging 共用 1forgen.site 这一个 zone,zone 级配置(fallback origin、通配 route)
 *   只有一份、只能指向一个 Worker → 自定义域名的真实流量只在生产接;staging 验证到 API 层为止
 *   (建 custom hostname / 证书签发 / 解绑),不配通配 route(配了会劫持生产流量)。见 docs/FORGE2.md §26.3。
 */

export type SaaSRow = {
  id: string
  project_id: string
  user_id: string
  hostname: string
  cf_id: string | null
  status: string
  ssl_status: string
  verification_json: string
  created_at: string
  updated_at: string
}

/** 一条需要用户配置的 DNS 记录 */
export type DnsRecord = { type: string; name: string; value: string }

/** 面向前端的域名记录(不暴露 cf_id 等内部字段) */
export type DomainView = {
  /** 本地行 id,解绑时用 */
  id: string
  hostname: string
  status: string
  sslStatus: string
  /** CNAME 要指向的目标 */
  cnameTarget: string
  /** 所有权验证记录(TXT,或域名已在 Cloudflare 上时的 HTTP) */
  ownership: DnsRecord[]
  /** 证书签发验证记录(TXT) */
  ssl: DnsRecord[]
  /** HTTP 所有权验证(仅当 Cloudflare 要求 http 方式时) */
  ownershipHttp: { url: string; body: string } | null
  ready: boolean
}

const CF_API = 'https://api.cloudflare.com/client/v4'

/** Cloudflare API 侧的错误码,调用方据此区分「已占用」「超出额度」等 */
/** Cloudflare custom-hostnames API 的错误码(官方表:reference/status-codes/custom-hostnames.mdx) */
export const CF_ERR = {
  /** zone 没开 SSL for SaaS */
  NO_QUOTA: 1404,
  /** zone 的 hostname 配额用尽 */
  QUOTA_EXCEEDED: 1405,
  /** 同 hostname 在本 zone 已存在(别的项目 / 历史残留) */
  DUPLICATE: 1406,
  /** custom hostname 在 Cloudflare 侧已不存在 */
  NOT_FOUND: 1436,
} as const

/** 1407–1411:Cloudflare 侧的 hostname 格式 / 保留域校验失败(含 example.com、非 ASCII、无法解析公共后缀) */
export function isHostnameRejected(cfCode: number): boolean {
  return cfCode >= 1407 && cfCode <= 1411
}

export class SaasError extends Error {
  constructor(
    public readonly cfCode: number,
    message: string,
  ) {
    super(message)
  }
}

async function cfFetch<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${CF_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  const data = (await res.json().catch(() => ({ success: false }))) as { success: boolean; result?: T; errors?: { code: number; message: string }[] }
  if (!data.success) {
    const err = data.errors?.[0]
    throw new SaasError(err?.code ?? res.status, err?.message ?? 'Cloudflare request failed')
  }
  return data.result as T
}

type CfCustomHostname = {
  id: string
  hostname: string
  status: string
  ssl: { status?: string; validation_records?: { txt_name?: string; txt_value?: string }[]; method?: string } | null
  ownership_verification?: { type?: string; name?: string; value?: string } | null
  ownership_verification_http?: { http_url?: string; http_body?: string } | null
}

export type CfHostnameSnapshot = Pick<CfCustomHostname, 'id' | 'hostname' | 'status' | 'ssl' | 'ownership_verification' | 'ownership_verification_http'>

/** 调 Cloudflare 建 custom hostname(DV 证书走 TXT 验证,不要求域名先在 Cloudflare 上) */
export async function createCustomHostname(token: string, zoneId: string, hostname: string): Promise<CfHostnameSnapshot> {
  const r = await cfFetch<CfCustomHostname>(token, `/zones/${zoneId}/custom_hostnames`, {
    method: 'POST',
    body: JSON.stringify({ hostname, ssl: { method: 'txt', type: 'dv', settings: { min_tls_version: '1.2' } } }),
  })
  return snapshot(r)
}

/** 读单个 custom hostname;Cloudflare 侧已不存在时抛 SaasError(cfCode = CF_ERR.NOT_FOUND) */
export async function getCustomHostname(token: string, zoneId: string, cfId: string): Promise<CfHostnameSnapshot> {
  const r = await cfFetch<CfCustomHostname>(token, `/zones/${zoneId}/custom_hostnames/${cfId}`)
  return snapshot(r)
}

/** 触发 Cloudflare 立即重新验证 custom hostname(与创建时参数相同) */
export async function patchCustomHostname(token: string, zoneId: string, cfId: string, hostname: string): Promise<CfHostnameSnapshot> {
  const r = await cfFetch<CfCustomHostname>(token, `/zones/${zoneId}/custom_hostnames/${cfId}`, {
    method: 'PATCH',
    body: JSON.stringify({ hostname, ssl: { method: 'txt', type: 'dv', settings: { min_tls_version: '1.2' } } }),
  })
  return snapshot(r)
}

/** 删除 custom hostname(用户解绑时调用) */
export async function deleteCustomHostname(token: string, zoneId: string, cfId: string): Promise<void> {
  await cfFetch<unknown>(token, `/zones/${zoneId}/custom_hostnames/${cfId}`, { method: 'DELETE' })
}

function snapshot(r: CfCustomHostname): CfHostnameSnapshot {
  return {
    id: r.id,
    hostname: r.hostname,
    status: r.status,
    ssl: r.ssl ?? null,
    ownership_verification: r.ownership_verification ?? null,
    ownership_verification_http: r.ownership_verification_http ?? null,
  }
}

/** 把 Cloudflare 返回的验证记录整理成给用户看的 DNS 指引 */
export function toView(row: SaaSRow, cnameTarget: string): DomainView {
  let v: Partial<CfHostnameSnapshot> = {}
  try {
    v = JSON.parse(row.verification_json) as Partial<CfHostnameSnapshot>
  } catch {
    v = {}
  }
  const ov = v.ownership_verification
  const http = v.ownership_verification_http
  return {
    id: row.id,
    hostname: row.hostname,
    status: row.status,
    sslStatus: row.ssl_status,
    cnameTarget,
    ownership: ov?.name ? [{ type: ov.type || 'txt', name: ov.name, value: ov.value ?? '' }] : [],
    ssl: (v.ssl?.validation_records ?? []).map((r) => ({ type: 'txt', name: r.txt_name ?? '', value: r.txt_value ?? '' })),
    ownershipHttp: http?.http_url ? { url: http.http_url, body: http.http_body ?? '' } : null,
    ready: row.status === 'active' && row.ssl_status === 'active',
  }
}

/** 域名格式校验:小写、去末尾点、必须是 FQDN,不允许平台自己的域名和 workers.dev */
export function normalizeHostname(input: string): string {
  return input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '')
}

export function validateHostname(hostname: string): 'tooLong' | 'invalid' | 'forbidden' | null {
  if (hostname.length > 253) return 'tooLong'
  if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname)) return 'invalid'
  // 平台自己的域名(含子域名后缀)不能当自定义域名:它们已经由本 Worker 按 slug / 路径路由
  if (hostname === '1forgen.site' || hostname.endsWith('.1forgen.site') || hostname.endsWith('.workers.dev')) return 'forbidden'
  return null
}
