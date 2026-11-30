/**
 * 任务落定后的邮件通知(见 docs/FORGE2.md §27)。
 *
 * 所有终态落定路径(commitJob / markJobFailed / cancelJob,以及 HITL 恢复上下文写失败)
 * 都调这里一次。它只做一件事:查用户偏好与任务耗时,够久且用户没关 → 发一封邮件。
 *
 * 三条铁律:
 *  1. **绝不影响落定**:任何异常都在这里吞掉并打日志。邮件发不出去不能让一个已成功的任务变失败,
 *     也不能让 cron 巡检因为 Resend 挂了而中断。
 *  2. **只在「真的迁移到终态」之后调**:调用方已经用条件 UPDATE 确认是自己完成的迁移
 *     (changes = 1),所以重放 / 已终态不会重复发。
 *  3. **耗时口径与巡检一致**:起点 COALESCE(dispatched_at, created_at),人门等待的时间不计入;
 *     终点是 jobs.updated_at(落定那条 UPDATE 写入的时刻),不是 'now' —— 发信可能被 waitUntil 推迟,
 *     cron 判死更是落后真实停止时刻几分钟,用 'now' 会把这段延迟算成任务的耗时。
 */

import type { Env } from '../types'
import { JOB_DONE_MIN_SECONDS, sendJobDoneEmail, type JobDoneNotice } from './email'
import { logEvent } from './events'
import { langOfPayload } from './i18n'
import type { NotifyStatus } from './messages/notify'

interface NotifyRow {
  email: string
  /** 列来自增量迁移;查询里用 COALESCE 兜底,没跑迁移时为 NULL → 当作开启 */
  notify_job_done: number | null
  user_id: string
  project_id: string
  project_name: string
  payload: string | null
  status: string
  error: string | null
  /** 秒;SQLite 的 julianday 差值 × 86400。日期列非法时为 NULL */
  elapsed: number | null
}

/** 任务终态 → 邮件状态。waiting_human 不是终态,不会走到这里。 */
function statusOf(jobStatus: string): NotifyStatus | null {
  if (jobStatus === 'succeeded') return 'succeeded'
  if (jobStatus === 'failed') return 'failed'
  if (jobStatus === 'cancelled') return 'cancelled'
  return null
}

/**
 * 只依赖 waitUntil:Hono 的 `c.executionCtx` 与 Cloudflare 的全局 ExecutionContext 是两个同名不同型,
 * 取二者共同的最小接口,调用方传哪一个都能过类型检查。
 */
export interface WaitUntil {
  waitUntil(promise: Promise<unknown>): void
}

/**
 * 落定后调用。永不抛错、永不 reject:调用方可以放心 await。
 * 传了 ctx 就用 waitUntil 后台发(不拖慢 agent 回调的响应);没传就同步等它结束 ——
 * cron 巡检(sweepJobs)整体被 waitUntil 包着,里面游离的 promise 不等就会随 Worker 一起被回收。
 */
export async function notifyJobDone(env: Env, jobId: string, ctx?: WaitUntil): Promise<void> {
  if (ctx) {
    ctx.waitUntil(
      notifyJobDoneInner(env, jobId).catch((err) => {
        console.error('[jobNotify] failed', jobId, err)
      })
    )
    return
  }
  try {
    await notifyJobDoneInner(env, jobId)
  } catch (err) {
    console.error('[jobNotify] failed', jobId, err)
  }
}

async function notifyJobDoneInner(env: Env, jobId: string): Promise<void> {
  // 没跑 db/schema.migrate-job-notify.sql 时 u.notify_job_done 列不存在,整条查询会报
  // no such column —— 这时退回不带偏好列的查询,当作开启(与迁移前行为一致:没有开关,直接发)。
  const row = await queryRow(env, jobId, true).catch((err) => {
    if (!/no such column/i.test(err instanceof Error ? err.message : String(err))) throw err
    return queryRow(env, jobId, false)
  })
  if (!row) return

  const status = statusOf(row.status)
  // 不是终态(理论上不会发生:调用方只在迁移成功后调)、或用户关了通知 → 不发
  if (!status) return
  if (!row.notify_job_done) return
  // 只对跑得久的任务发:几秒就结束的小改动不打扰。
  // elapsed 理论上不会为 NULL(两个日期列都是 NOT NULL),但 julianday 对非法日期会返回 NULL,
  // 与其发一封「耗时约 NaN 分钟」的邮件,不如当它不满足条件、不发。
  const elapsed = row.elapsed
  if (elapsed === null || !Number.isFinite(elapsed) || elapsed < JOB_DONE_MIN_SECONDS) return

  // PUBLIC_BASE_URL 是必填绑定(两环境各配各的),邮件链接固定指向任务所在的环境,
  // 与验证邮件同一个口径(见 src/lib/email.ts 的 verificationUrl)。不硬编码域名。
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, '')
  const link = `${base}/workspace/${encodeURIComponent(row.project_id)}`

  let payload: { idea?: unknown; message?: unknown } = {}
  try {
    payload = JSON.parse(row.payload ?? '{}') as { idea?: unknown; message?: unknown }
  } catch {
    payload = {}
  }
  const notice: JobDoneNotice = {
    status,
    lang: langOfPayload(row.payload),
    projectName: row.project_name,
    prompt: String(payload.idea ?? payload.message ?? ''),
    link,
    reason: status === 'failed' ? (row.error ?? '') : undefined,
    elapsedSec: elapsed,
  }
  // 发送结果落一条埋点:Worker 日志在 waitUntil 里不一定看得到,运营要能回答「这封到底发没发、为什么没发」。
  // 用户关了通知 / 任务太短是正常的不发送,不记。logEvent 自己吞错,不会影响发信。
  try {
    await sendJobDoneEmail(env, row.email, notice)
    await logEvent(env.DB, row.user_id, 'job_notify', { jobId, status, ok: true, elapsedSec: elapsed })
  } catch (err) {
    await logEvent(env.DB, row.user_id, 'job_notify', {
      jobId,
      status,
      ok: false,
      error: String(err instanceof Error ? err.message : err).slice(0, 300),
    })
    throw err
  }
}

function queryRow(env: Env, jobId: string, withPreference: boolean): Promise<NotifyRow | null> {
  return env.DB
    .prepare(
      `SELECT u.email,
         ${withPreference ? 'COALESCE(u.notify_job_done, 1)' : '1'} AS notify_job_done,
         u.id AS user_id,
         p.id AS project_id, p.name AS project_name,
         j.payload, j.status, j.error,
         CAST((julianday(j.updated_at) - julianday(COALESCE(j.dispatched_at, j.created_at))) * 86400 AS INTEGER) AS elapsed
       FROM jobs j
       JOIN users u ON u.id = j.user_id
       JOIN projects p ON p.id = j.project_id
       WHERE j.id = ?`
    )
    .bind(jobId)
    .first<NotifyRow>()
}
