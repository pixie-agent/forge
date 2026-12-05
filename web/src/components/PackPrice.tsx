import { useEffect, useState } from 'react'
import { formatPrice } from '../lib/billing'
import { useI18n } from '../lib/i18n'
import type { CreditPack, PackPromo } from '../lib/types'

/**
 * 充值包的价格行:原价,或「优惠价 + 划掉的原价 + 截止日期」。
 *
 * 首页价格区块与 /billing 共用这一处,保证两边显示一致。数字与日期全部来自 `GET /api/billing/plans`
 * 的 `promo` 字段(服务端 src/lib/plans.ts 是价格与优惠的唯一来源),这里不写死任何金额或日期。
 *
 * `promo` 只在优惠期内由服务端下发。页面开着跨过截止时间时,`usePromoLive` 会让这一行自己退回原价 ——
 * 不留下空的标签或停在 0 的倒计时,也不需要刷新页面。
 */

/** 截止时间是否已到。无法解析的截止时间按「已结束」处理,与服务端的判断方向一致 */
function promoEnded(promo: PackPromo, now: number): boolean {
  const end = Date.parse(promo.endsAt)
  return !Number.isFinite(end) || now >= end
}

/**
 * 优惠此刻是否仍然有效,按秒刷新到截止为止。
 * 服务端已经只在优惠期内下发 `promo`,这里兜的是「页面开着跨过截止时间」的情况。
 */
function usePromoLive(promo: PackPromo | undefined): boolean {
  const [live, setLive] = useState(() => (promo ? !promoEnded(promo, Date.now()) : false))
  useEffect(() => {
    if (!promo || promoEnded(promo, Date.now())) {
      setLive(false)
      return
    }
    setLive(true)
    const timer = setInterval(() => {
      if (promoEnded(promo, Date.now())) {
        setLive(false)
        clearInterval(timer)
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [promo])
  return live
}

/** 截止日期按浏览器本地时区、以当前界面语言格式化(访客看到的是自己时区里的「哪天结束」) */
function formatEndsOn(iso: string, lang: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric' }).format(d)
}

export function PackPrice({ pack, currency }: { pack: CreditPack; currency: string }) {
  const { t, lang } = useI18n()
  const promoLive = usePromoLive(pack.promo)
  const promo = promoLive ? pack.promo : undefined

  // 没有优惠(或优惠已结束):与接入优惠之前完全一样的价格行
  if (!promo) return <p className="text-2xl font-semibold text-gray-100">{formatPrice(pack.priceMinor, currency)}</p>

  const endsOn = formatEndsOn(promo.endsAt, lang)
  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-2xl font-semibold text-amber-300">{formatPrice(promo.priceMinor, currency)}</span>
        <span className="text-sm text-gray-500 line-through">{formatPrice(pack.priceMinor, currency)}</span>
        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
          {t('billing.promo.badge', { percent: promo.percentOff })}
        </span>
      </p>
      {endsOn && <p className="mt-1 text-xs text-amber-300/80">{t('billing.promo.endsOn', { date: endsOn })}</p>}
    </div>
  )
}
