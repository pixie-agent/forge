/**
 * 用户当前的订阅档位(Plus / Pro)。付费功能的开关都以此为准,不要在前端自己猜。
 *
 * 「付费用户」= subscriptions 表里有一条 status 为 active / trialing 的记录;取价最高的那档
 * (Pro > Plus),极端情况下用户同时持有两档也按高档算。其余状态(canceled / past_due / unpaid /
 * expired / paused)一律视为无订阅 —— 与后台仪表盘统计 active_subscriptions 的口径一致(src/lib/dashboard.ts)。
 *
 * 刻意不在 getSessionUser 里查:那个函数每个请求都跑,多一次查询不划算。只有 /api/auth/me(前端刷新用户)
 * 和需要校验的接口(自定义域名)才显式调用。
 *
 * 后台赠送的档位(provider = 'manual',见 grantPlan)与付费订阅共用这张表、同一套校验:
 * 付费订阅按月续期,赠送档位可以带到期日,过了到期日就不再生效。
 */

/** 与 subscriptions.catalog_id 完全一致(plan_plus / plan_pro),不要再维护第二套名字 */
export type PlanId = 'plan_plus' | 'plan_pro'

/** 后台赠送档位写入的 provider;仪表盘按它把赠送订阅从付费口径里剔除 */
export const MANUAL_PROVIDER = 'manual'

/** 赠送档位的默认有效期(天):接口层用它把「天」换算成到期时间 */
export const MANUAL_PLAN_DEFAULT_DAYS = 30

const RANK: Record<PlanId, number> = { plan_plus: 1, plan_pro: 2 }

/** 赠送行的主键:每个用户固定一条,重复赠送 = 覆盖(不与 Creem 的 `sub_...` id 冲突) */
export function manualPlanId(userId: string): string {
  return `manual_${userId}`
}

/**
 * 返回当前生效的档位;没有活跃订阅返回 null。
 * manual 行带到期日时,到期即视为无效 —— 校验与付费订阅完全一致,调用方无需区分来源。
 */
export async function activePlan(db: D1Database, userId: string): Promise<PlanId | null> {
  const { results } = await db
    .prepare(
      `SELECT catalog_id FROM subscriptions
       WHERE user_id = ? AND status IN ('active', 'trialing')
         AND (provider <> '${MANUAL_PROVIDER}' OR current_period_end IS NULL OR current_period_end > datetime('now'))`
    )
    .bind(userId)
    .all<{ catalog_id: string }>()
  let best: PlanId | null = null
  for (const r of results) {
    const id = r.catalog_id as PlanId
    if (id in RANK && (best === null || RANK[id] > RANK[best])) best = id
  }
  return best
}

/** 后台赠送档位的结果:用户 id + 赠送后的档位与到期日 */
export interface ManualPlanGrant {
  userId: string
  catalogId: PlanId
  periodEnd: string | null
}

/**
 * 后台给用户开通档位(不收费)。同一用户只保留**一条** manual 行:重复赠送 = 覆盖档位与到期日,
 * 不累加、不叠加;与付费订阅互不影响(付费订阅取消后,manual 行仍然独立生效,反之亦然)。
 *
 * `expiresAt` 为空 = 永久;否则须为 SQLite 可比较的 UTC 时间串(`YYYY-MM-DD HH:MM:SS`),
 * 与 `datetime('now')` 同格式才能在 activePlan 里做字符串比较。校验由接口层负责。
 */
export async function grantPlan(
  db: D1Database,
  userId: string,
  planId: PlanId,
  expiresAt: string | null
): Promise<ManualPlanGrant> {
  await db
    .prepare(
      `INSERT INTO subscriptions (id, user_id, provider, product_id, catalog_id, status, current_period_end)
       VALUES (?, ?, ?, '', ?, 'active', ?)
       ON CONFLICT(id) DO UPDATE SET
         catalog_id = excluded.catalog_id,
         status = 'active',
         current_period_end = excluded.current_period_end,
         updated_at = datetime('now')`
    )
    .bind(manualPlanId(userId), userId, MANUAL_PROVIDER, planId, expiresAt)
    .run()
  return { userId, catalogId: planId, periodEnd: expiresAt }
}

/** 撤回赠送:把 manual 行置为 expired(保留审计痕迹,不物理删除) */
export async function revokePlan(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `UPDATE subscriptions SET status = 'expired', updated_at = datetime('now')
       WHERE id = ? AND provider = ? AND status = 'active'
       RETURNING id`
    )
    .bind(manualPlanId(userId), MANUAL_PROVIDER)
    .run()
  return row.meta.changes > 0
}
