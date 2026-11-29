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

function CopyBox({ label, record }: { label: string; record: DnsRecord }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const text = `${record.type} ${record.name} ${record.value}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(record.value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span className="w-10 font-mono text-gray-500">{record.type}</span>
      <span className="font-mono text-gray-300">{record.name}</span>
      <span className="text-gray-600">→</span>
      <code className="rounded bg-gray-950 px-1.5 py-0.5 font-mono text-indigo-300">{record.value}</code>
      <button onClick={copy} className="rounded border border-gray-700 px-1.5 py-0.5 text-gray-400 hover:bg-gray-800 hover:text-gray-200">
        {copied ? t('domain.copied') : t('domain.copy')}
      </button>
      <span className="sr-only">{label}</span>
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
            return (
              <li key={d.hostname} className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-sm text-gray-100">{d.hostname}</span>
                  <span className={`flex items-center gap-1.5 text-xs ${ready ? 'text-emerald-300' : 'text-amber-300'}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${ready ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'}`} />
                    {statusText}
                  </span>
                  <span className="text-xs text-gray-400">{sslText}</span>
                  <button onClick={() => void load()} className="ml-auto rounded border border-gray-700 px-2 py-0.5 text-xs text-gray-400 hover:bg-gray-800 hover:text-gray-200">
                    {t('domain.refresh')}
                  </button>
                  <button onClick={() => void remove(d)} className="rounded border border-red-500/30 px-2 py-0.5 text-xs text-red-300 hover:bg-red-500/10">
                    {t('domain.remove')}
                  </button>
                </div>

                {!ready && (
                  <div className="mt-3 flex flex-col gap-2 border-t border-gray-800 pt-3">
                    <p className="text-xs font-medium text-gray-300">{t('domain.dns.title')}</p>
                    <CopyBox label={t('domain.dns.cname')} record={{ type: 'CNAME', name: d.hostname, value: d.cnameTarget }} />
                    <p className="mt-1 text-[11px] leading-relaxed text-gray-500">{t('domain.dns.hostHint')}</p>
                    <p className="mt-1 text-xs text-gray-400">{t('domain.dns.verify')}</p>
                    {d.ownership.map((r, i) => (
                      <CopyBox key={`o${i}`} label={t('domain.dns.verify')} record={r} />
                    ))}
                    {d.ssl.map((r, i) => (
                      <CopyBox key={`s${i}`} label={t('domain.dns.verify')} record={r} />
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
