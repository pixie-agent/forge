/**
 * 留资邮件通知(docs/FORGE2.md §32):生成的网站通过 db.add 往线上数据写入一条记录时,
 * 给项目主人发一封「收到新留资」的邮件。整体设计对齐 jobNotify.ts:
 *   - 永不抛出、永不阻塞写入:所有失败只记日志 / logEvent 审计
 *   - 通过 `WaitUntil` 在响应之后异步发送(ctx 不在(如测试直接调用)则整件事不发生)
 *   - users.notify_leads 列还没迁移出来时按「默认开启」兜底(列缺失的查询自动降级重试)
 *
 * 合批:15 分钟冷却窗口。窗口内的后续留资只累加 KV 里的 pending 计数,窗口结束时(或窗口外
 * 的下一次留资触发时)把累计的条数一次发出 —— 访客连点十下不会给主人发十封邮件。
 * 状态放在 APPDATA KV 的 `ln/{projectId}` 键下(不与生成应用的 `p/{projectId}:…` 键空间重叠)。
 */

import type { Env } from '../types'
import { sendLeadNotifyEmail } from './email'
import { logEvent } from './events'
import type { WaitUntil } from './jobNotify'

/** 两次留资邮件之间的最小间隔;窗口内的留资合并进下一封 */
export const LEAD_COOLDOWN_MS = 15 * 60 * 1000

/** 邮件里最多列出的集合名数量 */
const MAX_COLLECTIONS = 5

/** 集合名的展示上限(单个),超长截断,避免一行长集合名撑爆邮件 */
const MAX_COLLECTION_NAME = 50

interface LeadState {
  /** 等待发送的留资条数(含冷却窗口内累计的) */
  pending: number
  /** 发生写入的集合名(去重,最多 MAX_COLLECTIONS 个) */
  collections: string[]
  /** 上一次发出邮件的时刻(ms);0 表示从未发过 */
  lastSent: number
}

const EMPTY_STATE: LeadState = { pending: 0, collections: [], lastSent: 0 }

function stateKey(projectId: string): string {
  return `ln/${projectId}`
}

async function readState(env: Env, projectId: string): Promise<LeadState> {
  try {
    const raw = await env.APPDATA.get(stateKey(projectId))
    if (!raw) return { ...EMPTY_STATE }
    const parsed = JSON.parse(raw) as Partial<LeadState>
    const pending = parsed.pending
    return {
      pending: typeof pending === 'number' && Number.isInteger(pending) && pending > 0 ? pending : 0,
      collections: Array.isArray(parsed.collections) ? parsed.collections.filter((c) => typeof c === 'string') : [],
      lastSent: typeof parsed.lastSent === 'number' && parsed.lastSent > 0 ? parsed.lastSent : 0,
    }
  } catch {
    return { ...EMPTY_STATE }
  }
}

function clipName(name: string): string {
  return name.length > MAX_COLLECTION_NAME ? `${name.slice(0, MAX_COLLECTION_NAME)}…` : name
}

/**
 * 入口:数据 API 的 db.add 在线上环境成功后调用。ctx 缺省时直接返回(本地/测试里调用安全)。
 */
export function queueLeadNotify(env: Env, ctx: WaitUntil | undefined, projectId: string, collection: string): void {
  if (!ctx) return
  ctx.waitUntil(
    leadNotify(env, projectId, collection).catch((err) => {
      console.warn('[lead-notify] failed', projectId, err instanceof Error ? err.message : String(err))
    })
  )
}

async function leadNotify(env: Env, projectId: string, collection: string): Promise<void> {
  const now = Date.now()
  const prev = await readState(env, projectId)
  const name = clipName(collection)
  const collections =
    prev.collections.includes(name) || name.length > MAX_COLLECTION_NAME
      ? prev.collections
      : [...prev.collections, name].slice(0, MAX_COLLECTIONS)
  const pending = prev.pending + 1

  // 冷却窗口内:只记账,不发信
  if (prev.lastSent && now - prev.lastSent < LEAD_COOLDOWN_MS) {
    await env.APPDATA.put(stateKey(projectId), JSON.stringify({ pending, collections, lastSent: prev.lastSent }))
    return
  }

  const owner = await ownerOf(env, projectId)
  // 主人不可达(没邮箱/关了开关)也把状态清零:之后不再反复查询
  if (!owner || !owner.email || !owner.notify_leads) {
    await env.APPDATA.put(stateKey(projectId), JSON.stringify({ pending: 0, collections: [], lastSent: now }))
    return
  }

  try {
    await sendLeadNotifyEmail(env, owner.email, owner.name, pending, collections.join(', ') || '-')
  } catch (err) {
    // 发送失败:保留待发计数与窗口起点,让下一次留资自然重试;不影响访客写入
    console.warn('[lead-notify] send failed', projectId, err instanceof Error ? err.message : String(err))
    await env.APPDATA.put(stateKey(projectId), JSON.stringify({ pending, collections, lastSent: prev.lastSent }))
    await logEvent(env.DB, owner.userId, 'lead_notify', { projectId, ok: false, count: pending })
    return
  }

  await env.APPDATA.put(stateKey(projectId), JSON.stringify({ pending: 0, collections: [], lastSent: now }))
  await logEvent(env.DB, owner.userId, 'lead_notify', { projectId, ok: true, count: pending })
}

interface OwnerRow {
  userId: string
  email: string
  name: string
  notify_leads: number
}

/** 项目主人(邮箱 + 留资开关 + 项目名)。notify_leads 列还没迁移出来时自动降级(默认开启)。 */
async function ownerOf(env: Env, projectId: string): Promise<OwnerRow | null> {
  const sql =
    'SELECT p.user_id AS userId, u.email AS email, p.name AS name, COALESCE(u.notify_leads, 1) AS notify_leads ' +
    'FROM projects p JOIN users u ON u.id = p.user_id WHERE p.id = ?'
  let row = await env.DB.prepare(sql).bind(projectId).first<OwnerRow>().catch(() => null)
  if (!row) {
    // 列不存在(no such column)→ 退回不含偏好列的查询,按开启处理(与 jobNotify 同一套兜底)
    row = await env.DB
      .prepare(
        'SELECT p.user_id AS userId, u.email AS email, p.name AS name, 1 AS notify_leads ' +
          'FROM projects p JOIN users u ON u.id = p.user_id WHERE p.id = ?'
      )
      .bind(projectId)
      .first<OwnerRow>()
      .catch(() => null)
  }
  return row ?? null
}
