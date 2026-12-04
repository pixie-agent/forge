/**
 * 注册来源追踪(见 db/schema.migrate-acquisition.sql)。
 *
 * 推广帖(Instagram / Threads / X)带 utm_* 参数链到首页;访客往往先逛几页、隔天才注册,
 * 所以不能只在注册请求那一刻读 URL —— 页面**每次加载**都看一眼,第一次拿到来源就存进
 * localStorage,之后**不覆盖**(首次触达为准:把用户最早是从哪来的记下来,而不是注册前
 * 最后点过的那个链接)。
 *
 * 只在「URL 上有 utm 参数」或「referrer 是外站」时才存:直接打开 / 站内跳转没有来源可记,
 * 不能拿空值占掉位置,否则后面真正的推广链接就存不进来了。
 *
 * 注册时由 Login.tsx 读出来随请求带上(`acquisitionBody()`);Google 登录是整页跳转,
 * 由 Login.tsx 把它拼进 /api/auth/google 的 query,服务端放进 OAuth state 带回来。
 */

const STORAGE_KEY = 'forge_acquisition'

/** 单个字段的最长保留长度:UTM 值可能很长(带追踪参数的落地页 URL),入库前截断 */
const MAX_FIELD = 200
const MAX_REFERRER = 500

/** 五个标准 UTM 参数 → users 表的列名(去掉 utm_ 前缀) */
const UTM_KEYS = ['source', 'medium', 'campaign', 'content', 'term'] as const
export type UtmKey = (typeof UTM_KEYS)[number]

export interface Acquisition {
  source: string | null
  medium: string | null
  campaign: string | null
  content: string | null
  term: string | null
  referrer: string | null
  /** 首次触达的时间(ISO),服务端只在注册时忽略它,不写库 */
  ts: string
}

/** 持久化的形状:字段可能缺失或为 null(没有那个 utm 参数),读取时按 null 处理 */
type Stored = Partial<Record<UtmKey, string | null>> & { referrer?: string | null; ts?: string }

function clip(value: string, max: number): string | null {
  const v = value.trim().slice(0, max)
  return v || null
}

/** 当前页面地址上的 utm 参数(全部为空时返回 null) */
export function utmFromLocation(search = location.search): Record<UtmKey, string | null> | null {
  const sp = new URLSearchParams(search)
  const out = {} as Record<UtmKey, string | null>
  let any = false
  for (const key of UTM_KEYS) {
    const raw = sp.get(`utm_${key}`)
    const v = raw ? clip(raw, MAX_FIELD) : null
    if (v) any = true
    out[key] = v
  }
  return any ? out : null
}

/** 外站 referrer:与本页同源(站内跳转)或为空(直接打开 / 隐私设置)时返回 null */
export function externalReferrer(referrer = document.referrer, origin = location.origin): string | null {
  if (!referrer) return null
  try {
    if (new URL(referrer).origin === origin) return null
  } catch {
    // 不是合法 URL(浏览器扩展、about:blank 之类):当作没有来源
    return null
  }
  return clip(referrer, MAX_REFERRER)
}

/**
 * 页面加载时调用:有来源且本地还没有 → 存下来。返回本次是否写入了。
 * localStorage 不可用(隐私模式)时静默放弃:注册照常进行,只是没有来源可记。
 */
export function captureAcquisition(): boolean {
  const utm = utmFromLocation()
  const referrer = externalReferrer()
  if (!utm && !referrer) return false
  try {
    if (localStorage.getItem(STORAGE_KEY)) return false
    const record: Stored = {
      ...(utm ?? { source: null, medium: null, campaign: null, content: null, term: null }),
      referrer,
      ts: new Date().toISOString(),
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

/** 读出已存的来源;没有 / 损坏时返回 null */
export function readAcquisition(): Acquisition | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Stored
    if (!s || typeof s !== 'object') return null
    const pick = (v: unknown) => (typeof v === 'string' && v ? v : null)
    return {
      source: pick(s.source),
      medium: pick(s.medium),
      campaign: pick(s.campaign),
      content: pick(s.content),
      term: pick(s.term),
      referrer: pick(s.referrer),
      ts: pick(s.ts) ?? new Date(0).toISOString(),
    }
  } catch {
    return null
  }
}

/**
 * 注册请求 body 里的 `acquisition` 字段(没有来源时为 undefined,body 里不带这个键)。
 * 只挑六个入库字段,不带 ts。
 */
export function acquisitionBody(): Omit<Acquisition, 'ts'> | undefined {
  const a = readAcquisition()
  if (!a) return undefined
  return { source: a.source, medium: a.medium, campaign: a.campaign, content: a.content, term: a.term, referrer: a.referrer }
}

/**
 * Google 登录是整页跳转,来源只能拼在 query 上:返回 `acq` 参数的**原始值**(JSON 文本),
 * 由调用方交给 URLSearchParams 编码 —— 这里不要再 encode 一次,否则服务端解一层后
 * 拿到的还是 `acq=%7B…%7D`,JSON.parse 失败,来源会被静默丢掉。没有来源时返回空串。
 */
export function acquisitionQuery(): string {
  const a = acquisitionBody()
  if (!a) return ''
  return JSON.stringify(a)
}

/** 后台 / 测试用:清掉已存的来源 */
export function clearAcquisition(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // localStorage 不可用时忽略
  }
}
