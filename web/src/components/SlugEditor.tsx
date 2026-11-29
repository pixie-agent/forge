import { useEffect, useId, useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { siteSuffix } from '../lib/site-url'

const SLUG_ERROR_KEYS = {
  'slug.tooShort': 'slug.err.tooShort',
  'slug.tooLong': 'slug.err.tooLong',
  'slug.invalidChars': 'slug.err.invalidChars',
  'slug.hyphenEdge': 'slug.err.hyphenEdge',
  'slug.allDigits': 'slug.err.allDigits',
  'slug.reserved': 'slug.err.reserved',
  'slug.taken': 'slug.err.taken',
} as const

type Props = {
  projectId: string
  slug: string
  /** 保存成功后把新 slug 同步给上层(以及时刷新公开链接等展示) */
  onRenamed: (slug: string) => void
  /** 保存成功 / 失败的提示出口(复用工作台已有的 notice 条) */
  onNotice: (text: string, tone: 'ok' | 'err') => void
}

/**
 * 公开子域名的查看与编辑:<slug>.app.1forgen.site。
 * 折叠时只显示当前地址和一个「修改」按钮;展开后是一个输入框 + 后缀,
 * 实时校验格式(本地规则)+ 可用性(防抖查接口),保存走 PUT /api/projects/:id/slug。
 */
export default function SlugEditor({ projectId, slug, onRenamed, onNotice }: Props) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(slug)
  const [saving, setSaving] = useState(false)
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null)
  const inputId = useId()

  // 关闭编辑态时丢弃未保存的输入
  useEffect(() => {
    if (!editing) {
      setValue(slug)
      setCheck(null)
    }
  }, [editing, slug])

  // 输入过程中:本地规则先判一遍,通过后防抖 400ms 查服务端可用性(主要是「是否已被占用」)
  useEffect(() => {
    if (!editing) return
    const v = value.trim().toLowerCase()
    if (!v) {
      setCheck(null)
      return
    }
    if (v.length < 3 || v.length > 30 || !/^[a-z0-9-]+$/.test(v) || v.startsWith('-') || v.endsWith('-') || /^\d+$/.test(v)) {
      setCheck({ ok: false, text: t('slug.rule') })
      return
    }
    let alive = true
    const timer = setTimeout(() => {
      api<{ available: boolean; reason?: string }>(`/api/projects/${projectId}/slug/check?slug=${encodeURIComponent(v)}`)
        .then((d) => {
          if (!alive) return
          if (d.available) setCheck({ ok: true, text: t('slug.err.available') })
          else if (d.reason === 'taken') setCheck({ ok: false, text: t('slug.err.taken') })
          else {
            const key = SLUG_ERROR_KEYS[`slug.${d.reason}` as keyof typeof SLUG_ERROR_KEYS]
            setCheck({ ok: false, text: key ? t(key) : t('slug.rule') })
          }
        })
        .catch(() => {
          if (alive) setCheck(null)
        })
    }, 400)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, editing, projectId])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const v = value.trim().toLowerCase()
    if (saving || !v || v === slug) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      const d = await api<{ slug: string; url: string }>(`/api/projects/${projectId}/slug`, { method: 'PUT', body: { slug: v } })
      onRenamed(d.slug)
      setEditing(false)
      onNotice(t('slug.saved', { slug: d.slug }), 'ok')
    } catch (err) {
      const code = (err as Error & { code?: string }).code
      const key = code ? SLUG_ERROR_KEYS[code as keyof typeof SLUG_ERROR_KEYS] : undefined
      onNotice(key ? t(key) : (err as Error).message, 'err')
    } finally {
      setSaving(false)
    }
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        title={t('slug.editTitle')}
        className="rounded-md border border-gray-700 px-2 py-0.5 text-gray-400 hover:bg-gray-800 hover:text-gray-200"
      >
        {t('slug.editTitle')}
      </button>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-1.5" aria-label={t('slug.editTitle')}>
      <label htmlFor={inputId} className="sr-only">
        {t('slug.label')}
      </label>
      <input
        id={inputId}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        minLength={3}
        maxLength={30}
        autoComplete="off"
        spellCheck={false}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === 'Escape') setEditing(false)
        }}
        className="w-36 rounded-md border border-gray-700 bg-gray-950 px-2 py-0.5 text-sm text-gray-100 focus:border-indigo-500 focus:outline-none"
      />
      <span className="text-xs text-gray-500">{siteSuffix()}</span>
      <button
        type="submit"
        disabled={saving || !check?.ok}
        className="rounded-md border border-emerald-500/40 px-2 py-0.5 text-emerald-300 hover:bg-emerald-500/10 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {saving ? t('slug.saving') : t('slug.save')}
      </button>
      <button
        type="button"
        onClick={() => setEditing(false)}
        className="rounded-md border border-gray-700 px-2 py-0.5 text-gray-400 hover:bg-gray-800"
      >
        {t('slug.cancel')}
      </button>
      {check && (
        <span className={`basis-full text-xs ${check.ok ? 'text-emerald-400' : 'text-amber-400'}`} role="status">
          {check.text}
        </span>
      )}
    </form>
  )
}
