/**
 * 限时优惠的本地测试(`node --test scripts/verify/promo.test.ts`)。
 *
 * 不引入测试框架:用 Node 自带的 `node:test`,直接导入 Worker 的真实模块(`src/lib/plans.ts`)。
 * 覆盖三件事:优惠期内的价格与接口字段、截止时间一到就自动结束、以及折扣码只在优惠期内带给 Creem。
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CREDIT_PACKS,
  PACK_PROMO,
  SUBSCRIPTION_PLANS,
  activePackPromo,
  checkoutDiscountCode,
  isPromoActive,
  promoPriceMinor,
} from '../../src/lib/plans.ts'

const END = Date.parse(PACK_PROMO.endsAt)
const before = (ms: number) => END - ms
const after = (ms: number) => END + ms

test('promo config: 50% off the smallest pack, ending 2026-12-12 00:00 UTC', () => {
  assert.equal(PACK_PROMO.packId, 'pack_20')
  assert.equal(PACK_PROMO.percentOff, 50)
  assert.equal(PACK_PROMO.endsAt, '2026-12-12T00:00:00Z')
})

test('half price of $9.00 is exactly $4.50 (450 minor units)', () => {
  const pack = CREDIT_PACKS.find((p) => p.id === 'pack_20')!
  assert.equal(pack.priceMinor, 900)
  assert.equal(promoPriceMinor(pack.priceMinor, 50), 450)
})

test('during the promo the discounted pack carries promo; other packs and plans do not', () => {
  const at = () => before(60_000)
  const promo = activePackPromo('pack_20', at)
  assert.deepEqual(promo, { priceMinor: 450, percentOff: 50, endsAt: '2026-12-12T00:00:00Z' })
  assert.equal(activePackPromo('pack_60', at), undefined)
  assert.equal(activePackPromo('pack_200', at), undefined)
  for (const plan of SUBSCRIPTION_PLANS) assert.equal(activePackPromo(plan.id, at), undefined)
})

test('the promo ends by itself at the deadline, with no redeploy', () => {
  assert.equal(isPromoActive(() => before(1)), true)
  assert.equal(isPromoActive(() => END), false, 'the deadline instant itself is already over')
  assert.equal(isPromoActive(() => after(1)), false)
  assert.equal(activePackPromo('pack_20', () => after(1)), undefined, 'no promo field after the deadline')
})

test('checkout carries the discount code only during the promo', () => {
  assert.equal(checkoutDiscountCode(() => before(1)), 'FORGE50')
  assert.equal(checkoutDiscountCode(() => after(1)), '', 'never send an expired code: Creem would reject the checkout')
})

test('the checkout route only ever sends the code for the promoted pack', () => {
  // Mirrors the gate in src/routes/billing.ts: other packs would be rejected by Creem ("cannot be applied")
  const codeFor = (kind: string, id: string, now: () => number) =>
    kind === 'pack' && id === PACK_PROMO.packId ? checkoutDiscountCode(now) : ''
  assert.equal(codeFor('pack', 'pack_20', () => before(1)), 'FORGE50')
  assert.equal(codeFor('pack', 'pack_60', () => before(1)), '')
  assert.equal(codeFor('pack', 'pack_200', () => before(1)), '')
  assert.equal(codeFor('plan', 'plan_plus', () => before(1)), '')
  assert.equal(codeFor('plan', 'plan_pro', () => before(1)), '')
})

test('base catalog is unchanged by the promo', () => {
  assert.deepEqual(
    CREDIT_PACKS.map((p) => [p.id, p.credits, p.priceMinor]),
    [['pack_20', 20, 900], ['pack_60', 60, 2500], ['pack_200', 200, 7900]]
  )
  assert.deepEqual(
    SUBSCRIPTION_PLANS.map((p) => [p.id, p.priceMinor]),
    [['plan_plus', 1900], ['plan_pro', 4900]]
  )
})
