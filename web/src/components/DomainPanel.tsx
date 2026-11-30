import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import { useT, type DictKey } from '../lib/i18n'

type DnsRecord = { type: string; name: string; value: string }
type Domain = {
  id: string
  hostname: string
  status: string
  sslStatus: string
  cnameTarget: string
  ownership: DnsRecord[]
  ssl: DnsRecord[]
  ownershipHttp: { url: string; body: string } | null
  ready: boolean
}

/** 服务端 code → 词条键;没映射到的走通用错误 */
const ERROR_KEYS: Record<string, DictKey> = {
  'domain.invalid': 'domain.err.invalid',
  'domain.forbidden': 'domain.err.forbidden',
  'domain.taken': 'domain.err.taken',
  'domain.duplicate': 'domain.err.duplicate',
  'domain.tooLong': 'domain.err.tooLong',
  'domain.planRequired': 'domain.err.planRequired',
  'err.tooFrequent': 'err.tooFrequent',
}

/** Cloudflare 的 ssl.status → 词条键 */
const SSL_KEYS: Record<string, DictKey> = {
  active: 'domain.ssl.active',
  pending: 'domain.ssl.pending',
  initializing: 'domain.ssl.initializing',
  validation_running: 'domain.ssl.validation_running',
  pending_validation: 'domain.ssl.pending_validation',
  deleted: 'domain.status.deleted',
}
const STATUS_KEYS: Record<string, DictKey> = {
  active: 'domain.status.active',
  moved: 'domain.status.moved',
  deleted: 'domain.status.deleted',
}

/**
 * DNS 服务商「自动补域名」时,用户在 Host / Name 栏该填的相对前缀。
 *
 * 要去掉的是用户所在 DNS 区域(zone)的后缀,而不是 hostname 本身。hostname 只有两级
 * (example.com)时它就是 zone;更深的 hostname(www.example.com)的 zone 是它的父域。
 *   ('www.example.com', 'example.com')                              → 'www'
 *   ('shop.www.example.com', 'example.com')                         → 'shop.www'
 *   ('_cf-custom-hostname.test003.1forgen.store', 'test003.1forgen.store') → '_cf-custom-hostname.test003'
 *   ('test003.1forgen.store', 'test003.1forgen.store')               → 'test003'
 * 记录名既不等于 hostname、也不以 `.zone` 结尾时不猜,返回 null(该行不显示前缀)。
 *
 * 已知局限:三级及更深的 hostname 这里按「zone = 父域」处理。若用户把 test003.1forgen.store
 * 本身当作独立 zone(而不是在 1forgen.store 下加记录),前缀应是其完整名称 —— 这种情况很少见,
 * 且面板的提示文案会告诉用户如何识别(记录列表里域名出现两次)。
 */
export function dnsPrefix(recordName: string, hostname: string): string | null {
  const zone = dnsZone(hostname)
  if (!zone) return null
  const suffix = '.' + zone
  if (recordName !== hostname && !recordName.endsWith(suffix)) return null
  const prefix = recordName.slice(0, -suffix.length)
  // 空串(记录名恰为 `.zone`)不展示
  return prefix || null
}

/**
 * 用户正在编辑的 DNS 区域:自动补域名型的服务商把记录名后面补上的就是它。
 * 两级 hostname(example.com)自己就是 zone;更深的取父域。与 dnsPrefix 去掉的后缀是同一个值,
 * 提示文案里「域名出现两次」的例子也要用它(例:test003.1forgen.store.1forgen.store)。
 */
export function dnsZone(hostname: string): string | null {
  if (!hostname) return null
  const labels = hostname.split('.')
  return labels.length > 2 ? labels.slice(1).join('.') : hostname
}

function CopyBox({ label, record, hostname }: { label: string; record: DnsRecord; hostname: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const [prefixCopied, setPrefixCopied] = useState(false)
  const prefix = dnsPrefix(record.name, hostname)
  const copy = async (text: string, set: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text)
      set(true)
      setTimeout(() => set(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }
  return (
    <div className="flex flex-col gap-1 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="w-10 font-mono text-gray-500">{record.type}</span>
        <code className="font-mono text-gray-300">{record.name}</code>
        <span className="text-gray-600">→</span>
        <code className="rounded bg-gray-950 px-1.5 py-0.5 font-mono text-indigo-300">{record.value}</code>
        <button
          onClick={() => copy(record.value, setCopied)}
          className="rounded border border-gray-700 px-1.5 py-0.5 text-gray-400 hover:bg-gray-800 hover:text-gray-200"
        >
          {copied ? t('domain.copied') : t('domain.copy')}
        </button>
        <span className="sr-only">{label}</span>
      </div>
      {prefix !== null && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-12">
          <span className="text-[11px] text-gray-500">{t('domain.dns.prefix')}:</span>
          <code className="font-mono text-gray-400">{prefix}</code>
          <button
            onClick={() => copy(prefix, setPrefixCopied)}
            className="rounded border border-gray-700 px-1.5 py-0 text-[10px] text-gray-400 hover:bg-gray-800 hover:text-gray-200"
          >
            {prefixCopied ? t('domain.copied') : t('domain.copyPrefix')}
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * 自定义域名面板:把用户自己的域名绑到已发布的项目(Cloudflare for SaaS)。
 * 添加后展示需要用户配置的 DNS 记录(CNAME + 所有权 / 证书 TXT),未就绪的每 10 秒轮询一次状态。
 */
export default function DomainPanel({ projectId, published, onNotice }: { projectId: string; published: boolean; onNotice: (text: string, tone: 'ok' | 'err') => void }) {
  const t = useT()
  const [domains, setDomains] = useState<Domain[]>([])
  const [configured, setConfigured] = useState(true)
  const [planRequired, setPlanRequired] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      const d = await api<{ domains: Domain[]; configured: boolean; planRequired?: boolean }>(`/api/projects/${projectId}/domains`)
      setDomains(d.domains)
      setConfigured(d.configured)
      setPlanRequired(Boolean(d.planRequired))
    } catch {
      /* leave previous state */
    } finally {
      setLoaded(true)
    }
  }, [projectId])

  useEffect(() => {
    void load()
  }, [load])

  // 未就绪的域名每 10 秒刷新一次(DNS 传播 + 证书签发都是分钟级)
  const hasPending = domains.some((d) => !d.ready)
  useEffect(() => {
    if (!hasPending) return
    const timer = setInterval(() => void load(), 10000)
    return () => clearInterval(timer)
  }, [hasPending, load])

  async function add(e: FormEvent) {
    e.preventDefault()
    const hostname = value.trim()
    if (!hostname || busy) return
    setBusy(true)
    try {
      await api<{ domain: Domain }>(`/api/projects/${projectId}/domains`, { method: 'POST', body: { hostname } })
      setValue('')
      await load()
      onNotice(t('domain.added', { hostname }), 'ok')
    } catch (err) {
      const code = (err as Error & { code?: string }).code
      onNotice(t(code && ERROR_KEYS[code] ? ERROR_KEYS[code] : 'domain.err.addFailed'), 'err')
    } finally {
      setBusy(false)
    }
  }

  async function remove(d: Domain) {
    if (!confirm(t('domain.removeConfirm'))) return
    try {
      await api(`/api/projects/${projectId}/domains/${encodeURIComponent(d.id)}`, { method: 'DELETE' })
      await load()
      onNotice(t('domain.removed'), 'ok')
    } catch (err) {
      onNotice((err as Error).message, 'err')
    }
  }

  /**
   * 「刷新状态」:让服务端 PATCH custom hostname,Cloudflare 会立即重新校验
   * (自然重试的退避最长会到 4 小时)。按钮只在请求进行中禁用;点击频率由服务端限制
   * (每个域名 10 秒一次,超了返回 err.tooFrequent),这里不另做客户端计时 ——
   * 否则冷却到期时没有重渲染,按钮会一直停在禁用态。
   */
  async function refreshOne(d: Domain) {
    if (refreshing.has(d.id)) return
    setRefreshing((prev) => new Set(prev).add(d.id))
    try {
      const { domain } = await api<{ domain: Domain }>(
        `/api/projects/${projectId}/domains/${encodeURIComponent(d.id)}/refresh`,
        { method: 'POST' },
      )
      setDomains((prev) => prev.map((x) => (x.id === d.id ? domain : x)))
    } catch (err) {
      const code = (err as Error & { code?: string }).code
      onNotice(t(code && ERROR_KEYS[code] ? ERROR_KEYS[code] : 'domain.err.refreshFailed'), 'err')
    } finally {
      setRefreshing((prev) => {
        const next = new Set(prev)
        next.delete(d.id)
        return next
      })
    }
  }

  if (!loaded) return null

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4 p-2 md:p-4">
      <div>
        <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-100">
          {t('domain.title')}
          <span
            title={t('domain.paidTitle')}
            className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300"
          >
            {t('domain.paid')}
          </span>
        </h3>
        <p className="mt-1 text-xs text-gray-400">{t('domain.intro')}</p>
      </div>

      {planRequired ? (
        <div className="flex flex-col gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium text-amber-300">{t('domain.paidTitle')}</p>
            <p className="mt-0.5 text-xs text-amber-200/70">{t('domain.paidHint')}</p>
          </div>
          <a
            href="/billing"
            className="whitespace-nowrap rounded-md bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/30"
          >
            {t('domain.upgrade')}
          </a>
        </div>
      ) : null}
      {!configured ? (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">{t('domain.notConfigured')}</p>
      ) : !published ? (
        <p className="rounded-lg border border-gray-700 bg-gray-800/50 px-3 py-2 text-xs text-gray-400">{t('domain.needsPublish')}</p>
      ) : planRequired ? null : (
        <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={t('domain.placeholder')}
            autoComplete="off"
            spellCheck={false}
            className="w-full rounded-md border border-gray-700 bg-gray-950 px-2.5 py-1.5 text-sm text-gray-100 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !value.trim()}
            className="whitespace-nowrap rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            {t('domain.add')}
          </button>
        </form>
      )}

      {domains.length === 0 ? null : (
        <>
          {planRequired && <p className="text-xs text-gray-500">{t('domain.paidKept')}</p>}
          <ul className="flex flex-col gap-3">
          {domains.map((d) => {
            const ready = d.ready
            const sslText = t(SSL_KEYS[d.sslStatus] ?? 'domain.ssl.pending')
            const statusText = t(STATUS_KEYS[d.status] ?? 'domain.status.pending')
            const refreshingThis = refreshing.has(d.id)
            return (
              <li key={d.hostname} className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-sm text-gray-100">{d.hostname}</span>
                  <span className={`flex items-center gap-1.5 text-xs ${ready ? 'text-emerald-300' : 'text-amber-300'}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${ready ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'}`} />
                    {statusText}
                  </span>
                  <span className="text-xs text-gray-400">{sslText}</span>
                  <button
                    onClick={() => void refreshOne(d)}
                    disabled={refreshingThis}
                    className="ml-auto rounded border border-gray-700 px-2 py-0.5 text-xs text-gray-400 hover:bg-gray-800 hover:text-gray-200 disabled:opacity-40"
                  >
                    {refreshingThis ? t('domain.refreshing') : t('domain.refresh')}
                  </button>
                  <button onClick={() => void remove(d)} className="rounded border border-red-500/30 px-2 py-0.5 text-xs text-red-300 hover:bg-red-500/10">
                    {t('domain.remove')}
                  </button>
                </div>

                {!ready && <p className="text-[11px] leading-relaxed text-gray-500">{t('domain.status.pendingHint')}</p>}

                {!ready && (
                  <div className="mt-3 flex flex-col gap-2 border-t border-gray-800 pt-3">
                    <p className="text-xs font-medium text-gray-300">{t('domain.dns.title')}</p>
                    {/* 每行是「类型 名称 → 记录值」:这里说明名称对应 Host / Name 栏,值对应 Value / Target 栏 */}
                    <p className="flex flex-wrap items-center gap-x-2 pl-10 text-[11px] text-gray-500">
                      <span>{t('domain.dns.hostLabel')}</span>
                      <span aria-hidden="true">→</span>
                      <span>{t('domain.dns.valueLabel')}</span>
                    </p>
                    <CopyBox label={t('domain.dns.cname')} record={{ type: 'CNAME', name: d.hostname, value: d.cnameTarget }} hostname={d.hostname} />
                    <p className="text-[11px] leading-relaxed text-gray-500">
                      {t('domain.dns.hostHint')}
                      <br />
                      {t('domain.dns.hostHintMistake', {
                        hostname: d.hostname,
                        zone: dnsZone(d.hostname) ?? d.hostname,
                        prefix: dnsPrefix(d.hostname, d.hostname) ?? '',
                      })}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">{t('domain.dns.verify')}</p>
                    {d.ownership.map((r, i) => (
                      <CopyBox key={`o${i}`} label={t('domain.dns.verify')} record={r} hostname={d.hostname} />
                    ))}
                    {d.ssl.map((r, i) => (
                      <CopyBox key={`s${i}`} label={t('domain.dns.verify')} record={r} hostname={d.hostname} />
                    ))}
                    {d.ownershipHttp && (
                      <p className="text-[11px] leading-relaxed text-gray-600">
                        {t('domain.dns.httpAlt')}
                        <code className="ml-1 font-mono text-gray-500">{d.ownershipHttp.url}</code>
                      </p>
                    )}
                  </div>
                )}
              </li>
            )
          })}
          </ul>
        </>
      )}
    </div>
  )
}
