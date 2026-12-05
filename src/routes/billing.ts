import { Hono } from 'hono'
import { activePlan } from '../lib/subscription'
import type { AppEnv } from '../types'
import { requireUser } from '../lib/auth'
import { JOB_COST } from '../lib/credits'
import { logEvent } from '../lib/events'
import {
  CREDIT_PACKS,
  PACK_PROMO,
  SUBSCRIPTION_PLANS,
  CURRENCY,
  activePackPromo,
  checkoutDiscountCode,
  findPack,
  findPlan,
} from '../lib/plans'
import {
  CreemDiscountRejectedError,
  creemCheckoutReady,
  creemCreateCheckout,
  creemProductId,
  handleCreemEvent,
  parseProductMap,
  verifyCreemSignature,
  type CreemWebhookEvent,
} from '../lib/creem'

/**
 * 计费:价目表、账户摘要(余额 + 流水 + 订单)、发起结账、MoR webhook。
 *
 * 阶段四已接 **Creem**(MoR):`POST /checkout` 创建结账会话并返回 `{ url }`,前端直接跳转;
 * `POST /webhook` 是**公开**端点(不挂用户鉴权,靠 `creem-signature` 签名校验),落 `orders` 与
 * `credit_ledger`(`purchase`)并加积分。见 docs/FORGE2.md §20 与 src/lib/creem.ts。
 */
const app = new Hono<AppEnv>()

/**
 * 价目表(**公开**):登录页、首页都可能展示价格,所以不挂鉴权。
 * 只回结构化数字,文案由前端 i18n 组装(见 src/lib/plans.ts 文件头)。
 */
app.get('/plans', (c) => {
  return c.json({
    currency: CURRENCY,
    /** 每个任务的积分价,前端据此算「这个包能生成多少次」 */
    jobCost: JOB_COST,
    // 优惠期内,被优惠的充值包多一个可选字段 `promo`;其余档位与优惠结束后都没有这个字段,
    // 所以响应结构向后兼容(旧前端忽略未知字段),优惠结束后自动恢复成原样、无需重新部署
    packs: CREDIT_PACKS.map((pack) => {
      const promo = activePackPromo(pack.id)
      return promo ? { ...pack, promo } : pack
    }),
    plans: SUBSCRIPTION_PLANS,
    /** 支付通道是否已开通(密钥与商品映射就绪)。未开通时前端禁用结账按钮并显示说明 */
    checkoutReady: creemCheckoutReady(c.env),
  })
})

/** 账户摘要:登录后可见,只回本人数据 */
app.use('/summary', requireUser)
app.get('/summary', async (c) => {
  const userId = c.get('user').id

  // 余额以 users.credits 为准 —— 账本是审计流水,极端情况下可能缺一条(见 src/lib/credits.ts 文件头)
  const user = await c.env.DB.prepare('SELECT credits FROM users WHERE id = ?')
    .bind(userId)
    .first<{ credits: number }>()

  const { results: ledger } = await c.env.DB
    .prepare(
      `SELECT id, delta, reason, ref_type, ref_id, balance_after, note, created_at
       FROM credit_ledger WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100`
    )
    .bind(userId)
    .all<{ id: string; delta: number; reason: string; ref_type: string; ref_id: string; balance_after: number; note: string; created_at: string }>()

  const { results: orders } = await c.env.DB
    .prepare(
      `SELECT id, provider, amount_minor, currency, credits, status, created_at, paid_at
       FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`
    )
    .bind(userId)
    .all<{ id: string; provider: string; amount_minor: number; currency: string; credits: number; status: string; created_at: string; paid_at: string | null }>()

  return c.json({
    credits: user?.credits ?? 0,
    ledger: ledger.map((r) => ({
      id: r.id,
      delta: r.delta,
      reason: r.reason,
      refType: r.ref_type,
      refId: r.ref_id,
      balanceAfter: r.balance_after,
      note: r.note,
      createdAt: r.created_at,
    })),
    orders: orders.map((r) => ({
      id: r.id,
      provider: r.provider,
      amountMinor: r.amount_minor,
      currency: r.currency,
      credits: r.credits,
      status: r.status,
      createdAt: r.created_at,
      paidAt: r.paid_at,
    })),
  })
})

/**
 * 发起结账:校验商品 → 调 Creem 建结账会话 → 返回 `{ url }` 让前端跳转。
 * 这里**不落 pending 订单** —— Creem 结账会话会过期,而 `checkout.completed` 才带得回 Creem 订单 id;
 * 预落一条 pending 行只会在用户放弃支付后留下永远不结的脏数据。订单一律在 webhook 结算时落。
 */
app.use('/checkout', requireUser)
app.post('/checkout', async (c) => {
  const body = await c.req.json<{ kind?: unknown; id?: unknown }>().catch(() => ({} as { kind?: unknown; id?: unknown }))
  const kind = body.kind
  const id = typeof body.id === 'string' ? body.id : ''

  const item = kind === 'pack' ? findPack(id) : kind === 'plan' ? findPlan(id) : undefined
  if (!item) return c.json({ error: '参数不合法' }, 400)

  // 用户类型只有三种:免费 / Plus / Pro(由活跃订阅决定,见 src/lib/subscription.ts)。为了让类型不混:
  //   - 一次性充值包只卖给免费用户:订阅用户每月自动到账 credits,再买包会让「付费身份」和「按量消耗」混在一起;
  //   - 已订阅的用户不能再订阅(重复扣款);换档 / 取消走 Creem 的客户门户,不在这里做。
  // 服务端是真正的门;前端只是据此隐藏入口。
  const current = await activePlan(c.env.DB, c.get('user').id)
  if (kind === 'pack' && current) return c.json({ code: 'billing.packNeedsFree' }, 402)
  if (kind === 'plan' && current) return c.json({ code: 'billing.alreadySubscribed' }, 409)

  if (!c.env.CREEM_API_KEY) return c.json({ error: '计费未配置' }, 503)
  const productId = creemProductId(c.env, id)
  if (!productId) {
    console.warn(`creem 商品未配置:${id}(已有映射 ${Object.keys(parseProductMap(c.env)).join(',') || '无'})`)
    return c.json({ error: '商品未配置' }, 503)
  }

  const user = c.get('user')
  const base = (c.env.PUBLIC_BASE_URL || new URL(c.req.url).origin).replace(/\/+$/, '')
  try {
    // 限时优惠:只在优惠期内、且只对被优惠的那个充值包带折扣码(见 src/lib/plans.ts 的 PACK_PROMO)。
    // Creem 对无效 / 过期的折扣码会直接拒绝结账(400 / 404),所以这里绝不带一个已过期的码。
    // 只对被优惠的那个充值包带码:别的充值包 / 订阅带了这个码会被 Creem 以「不适用于该商品」拒绝
    const discountCode = kind === 'pack' && id === PACK_PROMO.packId ? checkoutDiscountCode() : ''
    const checkoutInput = {
      productId,
      userId: user.id,
      email: user.email,
      successUrl: `${base}/billing?checkout=success`,
    }
    try {
      // 折扣码还没在门店建好时 Creem 会拒绝带码的请求:退回原价重试一次,保证这个包买得了。
      // 这是保护而不是优惠 —— 折扣码没建好就不该部署本功能(接口此时仍会显示优惠价)。
      const { checkoutUrl } = await creemCreateCheckout(c.env, {
        ...checkoutInput,
        requestId: crypto.randomUUID(),
        ...(discountCode ? { discountCode } : {}),
      })
      await logEvent(c.env.DB, user.id, 'checkout_start', { kind, id, ...(discountCode ? { promo: discountCode } : {}) })
      return c.json({ url: checkoutUrl })
    } catch (err) {
      // 只有 Creem 明确因折扣码拒绝时才退回原价(折扣码没建好 / 已失效);其它错误照常向上抛。
      // ⚠️ 这是**保护**而不是优惠:此时用户在页面上看到的是优惠价,结账页却是原价。
      // 折扣码没在门店建好之前不应该部署这个功能 —— 这条日志出现就说明配置没到位。
      if (!(err instanceof CreemDiscountRejectedError)) throw err
      console.error(`creem 折扣码被拒,退回原价结账(code=${discountCode}):${err.message}`)
      const { checkoutUrl } = await creemCreateCheckout(c.env, { ...checkoutInput, requestId: crypto.randomUUID() })
      await logEvent(c.env.DB, user.id, 'checkout_start', { kind, id, promo: 'fallback' })
      return c.json({ url: checkoutUrl })
    }
  } catch (err) {
    console.error('创建 Creem 结账失败', err)
    return c.json({ error: err instanceof Error ? err.message : '创建结账失败' }, 502)
  }
})

/**
 * Creem webhook(**公开**,不挂 requireUser):签名校验通过才处理。
 *
 * 之所以公开:调用方是 Creem 的服务器,没有浏览器 cookie;鉴权靠 `creem-signature`
 * (HMAC-SHA256(原始请求体, CREEM_WEBHOOK_SECRET))。注意必须用**未解析的原始 body** 计算。
 *
 * 返回 5xx 时 Creem 会按退避重试(5 次 / 24h 内),所以「暂时处理不了」就抛出去让它重试;
 * 已处理过的重放由 `orders` 唯一索引挡掉(见 src/lib/creem.ts 文件头)。
 */
app.post('/webhook', async (c) => {
  if (!c.env.CREEM_WEBHOOK_SECRET) return c.json({ error: '计费未配置' }, 503)

  const raw = await c.req.text()
  const ok = await verifyCreemSignature(raw, c.req.header('creem-signature') ?? null, c.env.CREEM_WEBHOOK_SECRET)
  if (!ok) {
    console.warn('creem webhook 签名校验失败')
    return c.json({ error: '签名校验失败' }, 401)
  }

  let event: CreemWebhookEvent
  try {
    event = JSON.parse(raw) as CreemWebhookEvent
  } catch {
    return c.json({ error: '非法请求体' }, 400)
  }

  try {
    const result = await handleCreemEvent(c.env, event)
    if (!result.handled) console.warn(`creem webhook 未处理:${event.eventType} — ${result.reason ?? ''}`)
    // 一律 200:已能判定的「不处理」(未知商品 / 重放 / 非目标事件)不该让 Creem 反复重试
    return c.json({ ok: true, handled: result.handled })
  } catch (err) {
    console.error(`creem webhook 处理失败:${event.eventType}`, err)
    return c.json({ error: '处理失败' }, 500)
  }
})

export const billingRoutes = app
