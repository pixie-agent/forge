/**
 * 计费目录:一次性充值包(prepaid credits)与按月订阅档位。
 *
 * **这里是价格与积分数量的唯一来源。**前端不复制一份 —— 它从 `GET /api/billing/plans` 拉,
 * 所以调价、加减档位只改本文件(与顶层 `wrangler.jsonc` 的「绑定各写一遍」不同,那是配置,
 * 这是业务数据,单点即可)。
 *
 * ⚠️ 价格是**占位值**,阶段四接入 MoR 时以对方后台创建的商品为准(两边必须对齐,否则
 * webhook 里的金额对不上本地目录)。届时把 `priceMinor` 换成 MoR 商品 ID 更稳妥 —— 见 docs/FORGE2.md §20。
 *
 * 只放**结构化数字**,不放任何自然语言文案(名称、卖点)。文案在前端 i18n 词典里按 id 组装,
 * 否则一张价目表会把中英文案钉死在服务端。
 */

/** 结算货币(ISO 4217)。MoR 一般按 USD 结算,海外预付统一用美元 */
export const CURRENCY = 'USD'

/** 一次性充值包:买断,积分长期有效(不设过期,避免用户觉得在催单) */
export interface CreditPack {
  id: string
  credits: number
  /** 最小货币单位(美分)。$9.00 → 900 */
  priceMinor: number
  /** 营销角标:popular / bestValue / ''(空则不打) */
  badge: 'popular' | 'bestValue' | ''
}

/** 订阅档位:按月自动续费,每月自动到账 `creditsPerPeriod` 分,可随时取消 */
export interface SubscriptionPlan {
  id: string
  /** 档位名(品牌词,如 Plus / Pro;不进 i18n 词典,直接展示) */
  name: string
  creditsPerPeriod: number
  priceMinor: number
  period: 'month'
  /** 营销角标,同 CreditPack.badge */
  badge: 'popular' | 'bestValue' | ''
}

/**
 * 充值包。**1 积分 = 1 次生成/修改**(`JOB_COST` 全为 1),所以这里的 `credits` 就是「能做多少次」。
 * 单价随档位递减(0.450 → 0.417 → 0.395 美元/次),给大额包一点性价比梯度。
 *
 * 定价依据(2026-10-20):单次生成的边际成本 ≈ $0.06~0.15(LLM token + Cloud Run 实例时间,
 * 见 src/lib/pricing.ts 的换算),另加 MoR 手续费(Creem 3.9% + $0.40/笔)。
 * 所以单价必须落在 $0.4 附近才能留出毛利;早期按 $0.09/次(100 积分 $9)定过价,
 * 那个档位是纯亏的(一次生成的成本就把整个包的利润吃光)。真实成本以 `job_usage.cost_usd` 实测为准。
 */
export const CREDIT_PACKS: CreditPack[] = [
  { id: 'pack_20', credits: 20, priceMinor: 900, badge: '' },
  { id: 'pack_60', credits: 60, priceMinor: 2500, badge: 'popular' },
  { id: 'pack_200', credits: 200, priceMinor: 7900, badge: 'bestValue' },
]

/** 订阅档位:月付,每月到账。取消后当月已发积分保留,次月不再续(单价略低于充值包,换留存) */
export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  { id: 'plan_plus', name: 'Plus', creditsPerPeriod: 50, priceMinor: 1900, period: 'month', badge: '' },
  { id: 'plan_pro', name: 'Pro', creditsPerPeriod: 150, priceMinor: 4900, period: 'month', badge: 'popular' },
]

export function findPack(id: string): CreditPack | undefined {
  return CREDIT_PACKS.find((p) => p.id === id)
}

// ─────────────────────────────── 限时优惠 ───────────────────────────────

/**
 * 对外暴露的优惠信息(`GET /api/billing/plans` 里挂在充值包上的可选字段 `promo`)。
 * 只放结构化数字与时间,文案仍由前端词典组装。
 */
export interface PackPromo {
  /** 优惠价(美分),等于 `priceMinor × (1 - discountPercent / 100)` */
  priceMinor: number
  /** 折扣百分比(整数)。展示「5 折」这类角标时用,避免前端自己反推 */
  percentOff: number
  /** 截止时间(ISO 8601,UTC)。到达这一刻优惠自动结束,前端据此显示截止日期 / 倒计时 */
  endsAt: string
}

/**
 * 限时优惠配置。**只在这一处**:开始 / 结束时间、折扣码、作用在哪个充值包上。
 *
 * ## 生效机制(为什么是折扣码)
 *  结账金额由 Creem 后台的商品与价格决定,本地数字必须与它对齐。这里用的是 **Creem 折扣码**
 *  (折扣码绑定 `pack_20` 这个商品,百分比 50%),`POST /checkout` 在优惠期内把它作为
 *  `discount_code` 带给 Creem,由 Creem 把 $9.00 减到 $4.50。没有新建 $4.50 商品 ——
 *  那种做法要在开始与结束时各改一次 `CREEM_PRODUCTS` 并各部署一次,做不到「到点自动结束」。
 *
 * ## 时间口径
 *  - `endsAt` 是 **UTC**:`2026-12-12T00:00:00Z`,即 **北京时间(UTC+8)2026-12-12 08:00**。
 *  - 判断用的是 Worker 的当前时间(`now()` → `Date.now()`),运行时是 UTC,
 *    所以到点后接口不再返回 `promo`、结账不再带折扣码,**无需重新部署**。
 *  - Creem 侧的折扣码也要设同一个截止时间(见 docs/FORGE2.md §20.9),两边一致。
 *
 * ## ⚠️ 上线前置(否则页面价与结账价对不上)
 *  Creem 对无效 / 过期 / 不适用于该商品的折扣码是 **直接拒绝整个结账请求(400 / 404)**,
 *  而不是按原价继续。所以折扣码必须先在生产门店建好并绑到 `pack_20`,再部署本文件。
 *  本文件无法知道门店里有没有这个码(Worker 运行时不查 Creem):码没建好时接口照样显示 $4.50,
 *  结账路由会在 Creem 拒绝后退回原价并打一条 error 日志(见 src/routes/billing.ts)——
 *  那是避免「这个包完全买不了」的保护,**不是优惠已生效的证明**。
 */
export const PACK_PROMO = {
  /** 作用的充值包 id */
  packId: 'pack_20',
  /** Creem 折扣码。空串 = 优惠未启用(接口不返回 promo,结账不带折扣码) */
  discountCode: 'FORGE50',
  percentOff: 50,
  endsAt: '2026-12-12T00:00:00Z', // UTC = 北京时间 2026-12-12 08:00(UTC+8)
} as const

/** 可注入的时钟:测试用,生产走 `Date.now()` */
export type Now = () => number

/** 优惠是否仍在进行中(未到截止时间)。截止时间无法解析时视为已结束 —— 宁可恢复原价 */
export function isPromoActive(now: Now = Date.now): boolean {
  const end = Date.parse(PACK_PROMO.endsAt)
  if (!Number.isFinite(end)) return false
  return now() < end
}

/** 优惠价(美分)。除不尽时向下取整,保证优惠价不会高于标称折扣 */
export function promoPriceMinor(base: number, percentOff: number): number {
  return Math.floor((base * (100 - percentOff)) / 100)
}

/** 结账时带给 Creem 的折扣码:仅在优惠期内、且配置了折扣码时非空 */
export function checkoutDiscountCode(now: Now = Date.now): string {
  return isPromoActive(now) && PACK_PROMO.discountCode ? PACK_PROMO.discountCode : ''
}

/**
 * 充值包当前生效的优惠(供 `GET /api/billing/plans` 附加到对应档位上)。
 * 优惠结束、或未配置折扣码时返回 `undefined` —— 响应结构与接入优惠之前完全一致,
 * 前端不会留下空的标签或空的倒计时。
 */
export function activePackPromo(packId: string, now: Now = Date.now): PackPromo | undefined {
  if (packId !== PACK_PROMO.packId) return undefined
  if (!PACK_PROMO.discountCode) return undefined
  if (!isPromoActive(now)) return undefined
  const pack = findPack(packId)
  if (!pack) return undefined
  return {
    priceMinor: promoPriceMinor(pack.priceMinor, PACK_PROMO.percentOff),
    percentOff: PACK_PROMO.percentOff,
    endsAt: PACK_PROMO.endsAt,
  }
}

export function findPlan(id: string): SubscriptionPlan | undefined {
  return SUBSCRIPTION_PLANS.find((p) => p.id === id)
}
