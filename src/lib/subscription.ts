/**
 * 用户当前的订阅档位(Plus / Pro)。付费功能的开关都以此为准,不要在前端自己猜。
 *
 * 「付费用户」= subscriptions 表里有一条 status 为 active / trialing 的记录;取价最高的那档
 * (Pro > Plus),极端情况下用户同时持有两档也按高档算。其余状态(canceled / past_due / unpaid /
 * expired / paused)一律视为无订阅 —— 与后台仪表盘统计 active_subscriptions 的口径一致(src/lib/dashboard.ts)。
 *
 * 刻意不在 getSessionUser 里查:那个函数每个请求都跑,多一次查询不划算。只有 /api/auth/me(前端刷新用户)
 * 和需要校验的接口(自定义域名)才显式调用。
 */

/** 与 subscriptions.catalog_id 完全一致(plan_plus / plan_pro),不要再维护第二套名字 */
export type PlanId = 'plan_plus' | 'plan_pro'

const RANK: Record<PlanId, number> = { plan_plus: 1, plan_pro: 2 }

/** 返回当前生效的档位;没有活跃订阅返回 null */
export async function activePlan(db: D1Database, userId: string): Promise<PlanId | null> {
  const { results } = await db
    .prepare("SELECT catalog_id FROM subscriptions WHERE user_id = ? AND status IN ('active', 'trialing')")
    .bind(userId)
    .all<{ catalog_id: string }>()
  let best: PlanId | null = null
  for (const r of results) {
    const id = r.catalog_id as PlanId
    if (id in RANK && (best === null || RANK[id] > RANK[best])) best = id
  }
  return best
}
