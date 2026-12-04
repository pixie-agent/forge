/**
 * 注册来源(见 db/schema.migrate-acquisition.sql)。
 *
 * 前端首次触达时把 utm_* 与 document.referrer 存进 localStorage,注册时随请求带上:
 *   - 邮箱注册:body.acquisition(对象)
 *   - Google 登录:/api/auth/google?acq=<URL 编码的 JSON>,服务端放进 OAuth state,回调时取回
 * 两条路最后都走 `acquisitionColumns()`,在这里统一做类型 / 长度 / 字符集的收敛 ——
 * 这些值会被后台页面直接渲染,入库前就不让控制字符和超长串进来。
 */

/** 五个 UTM 字段 → users 表的列名 */
const FIELDS = ['source', 'medium', 'campaign', 'content', 'term'] as const
type Field = (typeof FIELDS)[number]

export interface Acquisition {
  source: string | null
  medium: string | null
  campaign: string | null
  content: string | null
  term: string | null
  referrer: string | null
}

/** 入库时的字段顺序:与 acquisitionColumns() 返回的绑定值一一对应 */
export const ACQUISITION_COLUMNS = ['signup_source', 'signup_medium', 'signup_campaign', 'signup_content', 'signup_term', 'signup_referrer'] as const

const MAX_FIELD = 200
const MAX_REFERRER = 500

function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  // 去掉控制字符(含换行):后台表格里一个来源就是一行
  const v = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max)
  return v || null
}

/**
 * 把任意输入收敛成 Acquisition:非对象、字段类型不对、全空 → null(调用方按「没有来源」处理)。
 * referrer 只接受 http(s) URL:它来自 document.referrer,正常情况下一定是 URL;
 * 其它值(扩展注入、被篡改的请求)直接丢弃,不让任意字符串进库。
 */
export function parseAcquisition(input: unknown): Acquisition | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const raw = input as Record<string, unknown>
  const out: Acquisition = {
    source: clean(raw.source, MAX_FIELD),
    medium: clean(raw.medium, MAX_FIELD),
    campaign: clean(raw.campaign, MAX_FIELD),
    content: clean(raw.content, MAX_FIELD),
    term: clean(raw.term, MAX_FIELD),
    referrer: null,
  }
  const ref = clean(raw.referrer, MAX_REFERRER)
  if (ref) {
    try {
      const u = new URL(ref)
      if (u.protocol === 'http:' || u.protocol === 'https:') out.referrer = ref
    } catch {
      // 不是合法 URL:丢弃
    }
  }
  const hasAny = FIELDS.some((f) => out[f] !== null) || out.referrer !== null
  return hasAny ? out : null
}

/** 解析 /api/auth/google?acq= 上的值(URL 编码的 JSON);没有 / 损坏 → null */
export function parseAcquisitionQuery(value: string | undefined): Acquisition | null {
  if (!value) return null
  try {
    return parseAcquisition(JSON.parse(value))
  } catch {
    return null
  }
}

/**
 * INSERT users 时可用的列名与占位符:`acquisition` 为 null 时返回空串(不改动原来的 SQL 形状)。
 * 绑定值用 acquisitionValues(),顺序一致。
 */
export function acquisitionInsertColumns(acq: Acquisition | null): string {
  return acq ? `, ${ACQUISITION_COLUMNS.join(', ')}` : ''
}
export function acquisitionInsertPlaceholders(acq: Acquisition | null): string {
  return acq ? `, ${ACQUISITION_COLUMNS.map(() => '?').join(', ')}` : ''
}
export function acquisitionValues(acq: Acquisition | null): (string | null)[] {
  return acq ? [acq.source, acq.medium, acq.campaign, acq.content, acq.term, acq.referrer] : []
}
