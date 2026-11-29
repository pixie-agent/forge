/**
 * 项目的公开子域名 slug,形如 <slug>.app.1forgen.site(生产)/ <slug>.app-staging.1forgen.site(staging)。
 *
 * 用户可随时修改,唯一要求是不与其他项目重复(projects.slug UNIQUE 约束兜底竞态)。
 * 这里集中三条规则:
 *   - 长度 3–30,字符 a-z / 0-9 / '-',首尾不能是 '-',不能全数字
 *   - 平台自身占用的名字是保留字,不能当 slug
 *   - 生成的默认 slug 取 5 位(36^5 ≈ 6 千万,够用且短),冲突时重试
 */

/** 平台自身的主机名与常见的易混淆名字;小写比较 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  // 平台自身的域名前缀(生产 / staging)
  'app', 'app-staging', 'www', 'forge', 'forge-v2',
  // 自定义域名功能的 zone 级入口(CNAME target / fallback origin),不能当 slug
  'customers', 'proxy-fallback',
  // 常见的系统 / 邮件 / 协议主机名
  'api', 'admin', 'mail', 'smtp', 'pop', 'imap', 'ftp', 'ns', 'ns1', 'ns2', 'mx',
  'cdn', 'static', 'assets', 'media', 'dev', 'staging', 'prod', 'production', 'test',
  'localhost', 'dashboard', 'billing', 'login', 'signup', 'register', 'oauth', 'callback',
  // 平台自身的路径前缀,避免与 /s/ /p/ 等产生视觉混淆
  's', 'p',
])

export const SLUG_MIN = 3
export const SLUG_MAX = 30

/** 校验用户输入的 slug;合法返回 null,否则返回错误码(由调用方翻译成用户语言) */
export function validateSlug(input: string): 'tooShort' | 'tooLong' | 'invalidChars' | 'hyphenEdge' | 'allDigits' | 'reserved' | null {
  const slug = input.trim().toLowerCase()
  if (slug.length < SLUG_MIN) return 'tooShort'
  if (slug.length > SLUG_MAX) return 'tooLong'
  if (!/^[a-z0-9-]+$/.test(slug)) return 'invalidChars'
  if (slug.startsWith('-') || slug.endsWith('-')) return 'hyphenEdge'
  if (/^\d+$/.test(slug)) return 'allDigits'
  if (RESERVED_SLUGS.has(slug)) return 'reserved'
  return null
}

/** 把 Host 头解析成 slug:命中平台子域名后缀时返回 slug,否则 null。
 *  基址来自 PUBLIC_BASE_URL(生产 https://app.1forgen.site → 后缀 .app.1forgen.site),
 *  staging 的 PUBLIC_BASE_URL 是 https://app-staging.1forgen.site,天然得到自己的后缀,两套环境互不串线。
 *  同时接受 *.workers.dev 的「<slug>.<worker>.workers.dev」形态,便于本地 / 未挂域名时调试。 */
export function slugFromHost(host: string, publicBaseUrl: string | undefined): string | null {
  const h = host.toLowerCase().split(':')[0].replace(/\.$/, '')
  if (!h) return null
  const base = publicBaseUrl ? new URL(publicBaseUrl).hostname.toLowerCase() : ''
  // 1) <slug>.<平台域名>
  if (base && h.endsWith('.' + base)) {
    const slug = h.slice(0, -(base.length + 1))
    // 只取一级:多级子域名(a.b.app.…)不认,避免绕过 slug 规则
    if (slug && !slug.includes('.')) return slug
  }
  return null
}

/** 拼出项目的公开地址(不带末尾斜杠),如 https://my-app.app.1forgen.site */
export function publicSiteUrl(slug: string, publicBaseUrl: string | undefined): string {
  const base = new URL(publicBaseUrl || 'https://app.1forgen.site')
  return `${base.protocol}//${slug}.${base.hostname}`
}

/** 平台站点的规范 origin(协议 + 主机名),优先 PUBLIC_BASE_URL;未配置时退回当前请求的 host */
export function publicSiteOrigin(publicBaseUrl: string | undefined, requestUrl?: string): string {
  if (publicBaseUrl) return new URL(publicBaseUrl).origin
  return requestUrl ? new URL(requestUrl).origin : 'https://app.1forgen.site'
}

function randomSlug(len = 5): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = crypto.getRandomValues(new Uint8Array(len))
  let out = ''
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length]
  return out
}

/** 生成一个当前库里不存在、且不是保留字的 slug(创建项目 / 克隆精选案例共用) */
export async function newUniqueSlug(db: D1Database): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const slug = randomSlug()
    if (RESERVED_SLUGS.has(slug)) continue
    const hit = await db.prepare('SELECT id FROM projects WHERE slug = ?').bind(slug).first()
    if (!hit) return slug
  }
  // 极端情况:加长到 8 位再试一轮
  for (let i = 0; i < 4; i++) {
    const slug = randomSlug(8)
    const hit = await db.prepare('SELECT id FROM projects WHERE slug = ?').bind(slug).first()
    if (!hit) return slug
  }
  return crypto.randomUUID().replace(/-/g, '').slice(0, 10)
}
