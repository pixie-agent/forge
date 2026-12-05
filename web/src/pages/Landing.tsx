import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../App'
import { api } from '../lib/api'
import { JOB_COST, SIGNUP_CREDITS } from '../lib/billing'
import { useT } from '../lib/i18n'
import type { DictKey } from '../lib/i18n/dict.zh'
import type { ShowcaseItem } from '../lib/types'
import PublicFooter from '../components/PublicFooter'
import PublicHeader from '../components/PublicHeader'
import PricingSection from '../components/PricingSection'
import { siteUrl } from '../lib/site-url'

/** 示例想法:只存词条键,渲染/点击时才取文本(切语言时按钮文字跟着变) */
const EXAMPLE_KEYS: DictKey[] = [
  'landing.example1',
  'landing.example2',
  'landing.example3',
  'landing.example4',
  'landing.example5',
  'landing.example6',
]

/** 价格区块的 id:副按钮「查看价格」滚到这里,与 PublicHeader 的 /pricing#pricing 链接对齐 */
const PRICING_ANCHOR_ID = 'pricing'

/** 精选案例截图的存放位置(scripts/showcase-thumbnails.mjs 生成,文件名就是项目 slug) */
function showcaseThumb(slug: string): string {
  return `/showcase/${encodeURIComponent(slug)}.webp`
}

/**
 * 精选案例的封面:线上站点的真实截图。
 *
 * 截图在 web/public/showcase/<slug>.webp,由 scripts/showcase-thumbnails.mjs 从线上站点截取。
 * 首屏只下载几张几十 KB 的小图,不再为每张卡片加载一个完整应用 —— 那既慢,又不稳定:
 * 站点脚本执行完之前 iframe 是一块空白,带入场动画的站点还可能把首屏文字卡在透明状态。
 * 想看实时站点,点封面即可(新标签页打开)。
 *
 * 没有截图的案例(新增精选后还没跑截图脚本)回退到原来的 iframe 实时预览,不会出现破图。
 */
function ShowcaseCover({ item }: { item: ShowcaseItem }) {
  const t = useT()
  const [noThumb, setNoThumb] = useState(false)
  const url = `${siteUrl(item.slug)}/`

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={`${item.name || t('projects.untitled')} — ${t('landing.showcaseOpen')}`}
      className="relative block aspect-[16/10] overflow-hidden bg-gray-950"
    >
      {!noThumb ? (
        <img
          src={showcaseThumb(item.slug)}
          alt=""
          loading="lazy"
          decoding="async"
          width={1200}
          height={750}
          onError={() => setNoThumb(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        // 回退:没有截图时用实时预览。iframe 以 400% 尺寸挂载再缩到 1/4,等价于 1200px 宽的桌面视口;
        // 站点由服务端 CSP sandbox(opaque origin)下发,嵌入不会拿到本页 origin。
        <iframe
          src={url}
          title=""
          aria-hidden="true"
          tabIndex={-1}
          loading="lazy"
          scrolling="no"
          className="pointer-events-none absolute left-0 top-0 h-[400%] w-[400%] origin-top-left scale-[0.25] border-0"
        />
      )}
    </a>
  )
}

export default function Landing() {
  const [idea, setIdea] = useState('')
  const [busy, setBusy] = useState(false)
  const [showcase, setShowcase] = useState<ShowcaseItem[]>([])
  const [cloningId, setCloningId] = useState('')
  const ideaInput = useRef<HTMLTextAreaElement>(null)
  const nav = useNavigate()
  const { user } = useAuth()
  const t = useT()

  // 精选案例是运营在后台勾选的,为空时整块不渲染(不占首页空间)
  useEffect(() => {
    api<{ projects: ShowcaseItem[] }>('/api/showcase')
      .then((d) => setShowcase(d.projects ?? []))
      .catch(() => setShowcase([]))
  }, [])

  async function start(text?: string) {
    const value = (text ?? idea).trim()
    // 没写想法时不把主按钮置灰:从社交渠道进来的访客第一眼就该看到可点的按钮,
    // 点了只是把光标放进输入框(置灰的按钮会让人以为「这里不能点」)
    if (!value) {
      ideaInput.current?.focus()
      return
    }
    if (busy) return
    setBusy(true)
    try {
      const { id } = await api<{ id: string }>('/api/projects', { method: 'POST', body: { idea: value } })
      nav(`/workspace/${id}?idea=${encodeURIComponent(value)}`)
    } catch (err) {
      const e = err as Error & { status?: number }
      if (e.status === 401) nav(`/login?idea=${encodeURIComponent(value)}`)
      else alert(e.message)
    } finally {
      setBusy(false)
    }
  }

  /**
   * 克隆精选案例:服务端把线上版本的源码与构建产物复制到新项目的草稿,不扣积分。
   * 未登录时把案例 id 带到登录页,登录成功后自动续跑(见 Login.tsx)。
   */
  async function clone(item: ShowcaseItem) {
    if (cloningId) return
    setCloningId(item.id)
    try {
      const { id } = await api<{ id: string }>(`/api/showcase/${item.id}/clone`, { method: 'POST' })
      nav(`/workspace/${id}`)
    } catch (err) {
      const e = err as Error & { status?: number }
      if (e.status === 401) nav(`/login?clone=${item.id}`)
      else alert(e.message)
    } finally {
      setCloningId('')
    }
  }

  /** 副按钮:平滑滚到价格区块(尊重系统「减少动态效果」设置) */
  function scrollToPricing() {
    document.getElementById(PRICING_ANCHOR_ID)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    })
  }

  return (
    <div className="flex min-h-screen flex-col bg-gray-950 text-gray-100">
      <PublicHeader />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-12 pt-8 text-center sm:pb-20 sm:pt-14">
        {/* ---------- Hero:一句话说清是什么 / 给谁用 ---------- */}
        <section className="mx-auto max-w-3xl">
          {/* Atelier:标题上方一道短金线,serif 大标题 + 金色斜体高亮 */}
          <div className="mx-auto mb-7 h-0.5 w-11 bg-indigo-600" aria-hidden="true" />
          <h1 className="font-serif text-4xl font-medium leading-[1.12] tracking-[-0.01em] sm:text-6xl">
            {t('landing.heroPrefix')}
            {/* 词与词之间的空格由词典决定:中日文不需要,拉丁/西里尔/谚文需要 */}
            {t('landing.heroSep')}
            <em className="italic text-indigo-300">{t('landing.heroHighlight')}</em>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl leading-relaxed text-gray-400">{t('landing.subtitle')}</p>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-gray-500">{t('landing.audience')}</p>

          {/* 主入口:输入想法直接开始。未登录时服务端 401 → 带着想法去登录页续跑 */}
          <div className="mt-8 rounded-lg border border-gray-800 bg-gray-900 p-4 text-left shadow-sm transition-colors focus-within:border-indigo-500">
            <textarea
              ref={ideaInput}
              aria-label={t('landing.placeholder')}
              className="min-h-[120px] w-full resize-none bg-transparent px-2 py-1 text-base outline-none placeholder:text-gray-600"
              placeholder={t('landing.placeholder')}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) start()
              }}
            />
            <p className="border-t border-gray-800 pt-3 text-xs text-gray-500">
              {t('landing.creditHint', { cost: JOB_COST, signup: SIGNUP_CREDITS })}
            </p>
          </div>

          {/* 两个明确的行动:主按钮开始(页面上唯一的「开始」),副按钮看价格 */}
          <div className="mt-5 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => start()}
              disabled={busy}
              className="rounded-md bg-indigo-600 px-8 py-3 text-sm font-medium tracking-[0.04em] text-white transition-colors hover:bg-indigo-500 disabled:opacity-40"
            >
              {busy ? t('landing.creating') : t('landing.primaryCta')}
            </button>
            <button
              type="button"
              onClick={scrollToPricing}
              className="rounded-md border border-gray-700 px-7 py-3 text-sm font-medium text-gray-300 transition-colors hover:border-gray-500 hover:text-gray-100"
            >
              {t('landing.secondaryCta')}
            </button>
          </div>

          {/* 手机上横向滑动一行展示示例,避免 6 个胶囊堆成三行把首屏拉长 */}
          <div className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:mt-6 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0">
            {EXAMPLE_KEYS.map((key) => (
              <button
                key={key}
                onClick={() => {
                  const value = t(key)
                  setIdea(value)
                  start(value)
                }}
                className="shrink-0 whitespace-nowrap rounded-sm px-0.5 pb-0.5 text-xs text-gray-400 underline decoration-gray-600 underline-offset-4 transition-colors hover:text-indigo-300 hover:decoration-indigo-500 sm:px-1"
              >
                {t(key)}
              </button>
            ))}
          </div>
        </section>

        {/* ---------- 精选案例:紧跟首屏,让访客先看到「真的能做出来」 ----------
            后台勾选 + 打标签后才出现;未登录点克隆会带上案例 id 去登录 */}
        {showcase.length > 0 && (
          <section className="mt-14 border-t border-gray-800 pt-10 sm:mt-20 sm:pt-14">
            <h2 className="font-serif text-xl font-medium sm:text-2xl">{t('landing.showcaseTitle')}</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-gray-400">{t('landing.showcaseSubtitle')}</p>
            <div className="mt-5 grid gap-3 text-left sm:mt-6 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
              {showcase.map((item) => (
                <article
                  key={item.id}
                  className="group flex flex-col overflow-hidden rounded-xl border border-gray-800 bg-gray-900/50 transition hover:border-gray-700"
                >
                  <ShowcaseCover item={item} />
                  <div className="flex flex-1 flex-col gap-3 px-3 py-2.5 sm:flex-row sm:items-start">
                    {/* 站点名 + 一句话说明:这一块也是「打开站点」的链接,卡片可点的面积尽量大 */}
                    <a href={`${siteUrl(item.slug)}/`} target="_blank" rel="noreferrer" className="min-w-0 flex-1">
                      <h3 className="truncate text-sm font-medium text-gray-100 transition-colors group-hover:text-indigo-300">
                        {item.name || t('projects.untitled')}
                      </h3>
                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-gray-500">{item.description}</p>
                      {item.tags.length > 0 && (
                        <p className="mt-1.5 truncate text-[11px] text-indigo-300/80">{item.tags.join(' · ')}</p>
                      )}
                      <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-indigo-400">
                        {t('landing.showcaseOpen')}
                        <svg
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          aria-hidden="true"
                          className="h-3 w-3"
                        >
                          <path d="M6 3h7v7M13 3 6.5 9.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    </a>
                    <button
                      onClick={() => clone(item)}
                      disabled={cloningId === item.id}
                      className="shrink-0 self-start rounded-md border border-gray-700 px-2.5 py-1 text-xs font-medium text-gray-300 transition-colors hover:border-indigo-500 hover:bg-indigo-500/10 hover:text-indigo-300 disabled:opacity-50"
                    >
                      {cloningId === item.id ? t('landing.showcaseCloning') : t('landing.showcaseClone')}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* ---------- 价格:案例正下方,数字全部来自 GET /api/billing/plans ----------
            Creem 复审要求注册前就能看到充值包与订阅的价格;id 同时是副按钮的滚动目标 */}
        <section id={PRICING_ANCHOR_ID} className="mt-14 scroll-mt-20 border-t border-gray-800 pt-10 sm:mt-20 sm:pt-14">
          <h2 className="font-serif text-xl font-medium sm:text-2xl">
            {t('landing.pricingHeadline', { credits: SIGNUP_CREDITS })}
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-gray-400">{t('landing.pricingBody')}</p>
          <div className="mt-5 rounded-2xl border border-gray-800 bg-gray-900/40 p-4 text-left sm:mt-6 sm:p-6">
            <PricingSection />
          </div>
          <div className="mt-6 flex flex-col items-center gap-3 text-sm sm:flex-row sm:flex-wrap sm:justify-center sm:gap-4">
            <Link
              to={user ? '/billing' : '/login'}
              className="w-full max-w-xs rounded-xl bg-indigo-600 px-5 py-2.5 font-medium text-white transition-colors hover:bg-indigo-500 sm:w-auto"
            >
              {t('pricing.cta')}
            </Link>
            <Link to="/pricing" className="text-gray-400 hover:text-gray-200">
              {t('pricing.viewFull')}
            </Link>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  )
}
