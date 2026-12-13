import type { Env } from '../types'
import { newToken } from './auth'
import { grant, interpolate, srv, type Lang } from './i18n'
import { planGrant } from './messages/grant'
import { leadNotifyMsg } from './messages/leadNotify'
import { findPlan } from './plans'
import { notifyHtml, notifySubject, notifyText, type NotifyStatus } from './messages/notify'

const encoder = new TextEncoder()

/** 验证 token 只以 SHA-256 入库:即使 D1 泄露,也拿不到可直接使用的验证链接 */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function newVerificationToken(): string {
  return newToken()
}

/**
 * 验证链接固定用 PUBLIC_BASE_URL(staging 自动指向 app-staging),避免有人用 workers.dev
 * 或自定义域名注册时把链接发到另一套环境。idea 透传,验证完可继续「登录后继续生成」。
 */
export function verificationUrl(env: Env, requestUrl: string, token: string, idea: string): string {
  const base = (env.PUBLIC_BASE_URL || new URL(requestUrl).origin).replace(/\/+$/, '')
  const u = new URL('/verify', base)
  u.searchParams.set('token', token)
  if (idea) u.searchParams.set('idea', idea)
  return u.toString()
}

/**
 * 用 Resend 的 REST API 发信(免费档 3,000 封/月、100 封/天)。
 * 未配置 key / 域名未验证 / 超配额时抛错,调用方负责降级(建号成功但提示重发)。
 * 选 Resend 而不是 Cloudflare Email Sending:后者要求 Workers Paid 订阅。
 */
async function sendEmail(env: Env, to: string, subject: string, text: string, html: string): Promise<string> {
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY 未配置')
  if (!env.EMAIL_FROM) throw new Error('EMAIL_FROM 未配置')
  const from = env.EMAIL_FROM
  const senderName = env.ENVIRONMENT === 'staging' ? 'Forge Staging' : 'Forge'
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: `${senderName} <${from}>`,
      to: [to],
      subject,
      text,
      html,
    }),
  })
  if (!res.ok) {
    // 把上游原因截断后带出,方便在 wrangler tail 里直接定位(配额/域名/权限)
    const detail = await res.text().catch(() => '')
    throw new Error(`Resend ${res.status}: ${detail.slice(0, 300)}`)
  }
  const data = await res.json<{ id?: string }>().catch(() => ({}) as { id?: string })
  return data.id ?? ''
}

/** 注册验证邮件:链接固定用 PUBLIC_BASE_URL,语言由注册/重发请求的界面语言决定 */
export async function sendVerificationEmail(
  env: Env,
  to: string,
  link: string,
  lang: Lang
): Promise<string> {
  return sendEmail(
    env,
    to,
    srv(lang, 'verify.subject'),
    srv(lang, 'verify.text', { link }),
    srv(lang, 'verify.html', { link })
  )
}

/**
 * 后台加积分的到账通知。
 * 后台操作不带收件人的界面语言,所以正文**中英双语**——不猜用户语言,也不给运营加一个语言选项。
 * 邮件只是通知,失败绝不影响加积分本身(调用方只统计成功/失败数)。
 */
export async function sendCreditGrantEmail(env: Env, to: string, amount: number, balance: number): Promise<string> {
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, '')
  const link = new URL('/', base).toString()
  const vars = { amount, balance, link }
  const subject = `${grant.zh.subject} · ${grant.en.subject}`
  const text = `${interpolate(grant.zh.text, vars)}\n\n---\n\n${interpolate(grant.en.text, vars)}`
  const html = `${interpolate(grant.zh.html, vars)}${interpolate(grant.en.html, vars)}`
  return sendEmail(env, to, subject, text, html)
}

/**
 * 「新留资」通知邮件。收件人语言不可得(users 表没有语言列),固定**中英双语** —— 理由同加积分邮件。
 * 邮件只是通知,失败由调用方(leadNotify.ts)记录并保留待发计数,绝不影响访客的写入本身。
 */
export async function sendLeadNotifyEmail(
  env: Env,
  to: string,
  name: string,
  count: number,
  collections: string
): Promise<string> {
  const base = env.PUBLIC_BASE_URL ? env.PUBLIC_BASE_URL.replace(/\/+$/, '') : ''
  const vars = { name, count, collections, link: base ? new URL('/', base).toString() : '' }
  const subject = `${leadNotifyMsg.zh.subject} · ${leadNotifyMsg.en.subject}`
  const text = `${interpolate(leadNotifyMsg.zh.text, vars)}\n\n---\n\n${interpolate(leadNotifyMsg.en.text, vars)}`
  const html = `${interpolate(leadNotifyMsg.zh.html, vars)}${interpolate(leadNotifyMsg.en.html, vars)}`
  return sendEmail(env, to, subject, text, html)
}

export interface CreditGrantNotice {
  to: string
  amount: number
  balance: number
}

/**
 * 批量发送到账通知:并发 8,单个失败只计数不影响其它人。
 * 批量人数上限由接口层控制(≤100),这里不再放大;Resend 免费档 100 封/天,超限会体现在 failed 里。
 */
export async function sendCreditGrantEmails(
  env: Env,
  notices: CreditGrantNotice[]
): Promise<{ sent: number; failed: number }> {
  const CONCURRENCY = 8
  let sent = 0
  let failed = 0
  for (let i = 0; i < notices.length; i += CONCURRENCY) {
    const chunk = notices.slice(i, i + CONCURRENCY)
    const results = await Promise.allSettled(
      chunk.map((n) => sendCreditGrantEmail(env, n.to, n.amount, n.balance))
    )
    for (const result of results) {
      if (result.status === 'fulfilled') sent += 1
      else {
        failed += 1
        console.error('[email] credit grant notice failed', result.reason)
      }
    }
  }
  return { sent, failed }
}

/** 到期日 → 邮件里的一句话说明;永久时给空串(中英各一条,避免在词典里拼句子) */
function planExpiryText(expiresAt: string | null, lang: 'zh' | 'en'): string {
  if (!expiresAt) return ''
  // 库里是 UTC 的 `YYYY-MM-DD HH:MM:SS`,按 UTC 的日期展示即可(到期判断在服务端,不依赖用户时区)
  const d = new Date(`${expiresAt.replace(' ', 'T')}Z`)
  if (Number.isNaN(d.getTime())) return ''
  const day = d.toISOString().slice(0, 10)
  return lang === 'zh' ? `有效期至 ${day}。` : `It is active until ${day}.`
}

/** 后台赠送档位的通知邮件(中英双语,同加积分邮件的理由:运营手动触发,不猜收件人语言) */
export async function sendPlanGrantEmail(env: Env, to: string, planId: string, expiresAt: string | null): Promise<string> {
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, '')
  const link = new URL('/', base).toString()
  const name = findPlan(planId)?.name ?? planId
  const vars = {
    plan: name,
    link,
    expiresZh: planExpiryText(expiresAt, 'zh'),
    expiresEn: planExpiryText(expiresAt, 'en'),
  }
  const subject = `${interpolate(planGrant.zh.subject, vars)} · ${interpolate(planGrant.en.subject, vars)}`
  const text = `${interpolate(planGrant.zh.text, vars)}\n\n---\n\n${interpolate(planGrant.en.text, vars)}`
  const html = `${interpolate(planGrant.zh.html, vars)}${interpolate(planGrant.en.html, vars)}`
  return sendEmail(env, to, subject, text, html)
}

export interface PlanGrantNotice {
  to: string
  plan: string
  expiresAt: string | null
}

/** 赠送档位邮件(单个用户;保留数组签名是为了与 sendCreditGrantEmails 对齐) */
export async function sendPlanGrantEmails(
  env: Env,
  notices: PlanGrantNotice[]
): Promise<{ sent: number; failed: number }> {
  const results = await Promise.allSettled(notices.map((n) => sendPlanGrantEmail(env, n.to, n.plan, n.expiresAt)))
  let sent = 0
  let failed = 0
  for (const result of results) {
    if (result.status === 'fulfilled') sent += 1
    else {
      failed += 1
      console.error('[email] plan grant notice failed', result.reason)
    }
  }
  return { sent, failed }
}

/**
 * 任务结束通知。
 *
 * 生成动辄十几分钟,用户切走之后只能靠轮询/SSE 守着页面。任务落定时发一封邮件把人叫回来。
 *  - **只对跑得久的任务发**:几秒钟就结束的小改动不值得打扰,阈值 JOB_DONE_MIN_SECONDS;
 *  - 语言用任务 payload 里**发起时的 lang**(回调是 agent / cron 触发的,不知道用户此刻用什么语言),
 *    文案见 src/lib/messages/notify.ts;
 *  - 失败绝不影响落定本身:调用方只统计,不抛。邮件发不出去不该把一个已经成功的任务变成失败。
 */
/**
 * 多久的任务才值得发邮件。这个阈值同时是 Resend 配额的闸门:免费档 100 封/天是**账户级共享**的,
 * 通知邮件挤掉注册验证邮件就得不偿失。实测多文件生成 15–20 分钟、小改动也要几分钟,5 分钟
 * 把通知限定在「用户真的会切走」的长任务上;任务与邮件 1:1,邮件量的上界就是长任务数。
 * 用户量上来之后如果要再收紧,优先调这个值,不要给验证邮件加限流。
 */
export const JOB_DONE_MIN_SECONDS = 5 * 60

export interface JobDoneNotice {
  status: NotifyStatus
  /** 任务发起时的语言 */
  lang: string
  /** 项目名(为空时文案层回落成「未命名项目」) */
  projectName: string
  /** 本次需求(原文,发送前截断) */
  prompt: string
  /** 打开项目的链接 */
  link: string
  /** 失败原因(仅 failed 用;其它状态忽略) */
  reason?: string
  /** 实际耗时(秒) */
  elapsedSec: number
}

export async function sendJobDoneEmail(env: Env, to: string, n: JobDoneNotice): Promise<string> {
  const prompt = n.prompt.replace(/\s+/g, ' ').trim().slice(0, 120)
  const reason = (n.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  // 向上取整:跑了 61 秒显示「1 分钟」而不是「0 分钟」;下限 1,避免出现「约 0 分钟」
  const minutes = Math.max(1, Math.ceil(n.elapsedSec / 60))
  const vars = {
    name: n.projectName,
    prompt,
    link: n.link,
    minutes,
    reason,
  }
  return sendEmail(
    env,
    to,
    notifySubject(n.lang, n.status, vars),
    notifyText(n.lang, n.status, vars),
    notifyHtml(n.lang, n.status, vars)
  )
}
