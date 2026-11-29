/**
 * 用户项目公开地址的唯一出口:<slug>.<平台域名>,如 https://my-app.app.1forgen.site。
 *
 * 平台域名不在前端写死 —— 生产与 staging 共用同一份 web/dist(AGENTS.md §2),
 * 基址由 Worker 通过 GET /api/auth/config 的 site_base 在运行时下发。
 * 配置到达之前(极短的首屏窗口)按当前页面的 host 推导,保证不会拼出错误环境的域名。
 */

let siteBase = ''

/** 由 EnvBadge / App 启动时在拉到 /api/auth/config 后调用 */
export function setSiteBase(base: string | undefined | null): void {
  siteBase = (base || '').trim().replace(/\/+$/, '')
}

/** 当前已知的平台基址(协议 + 主机名),如 https://app.1forgen.site */
export function getSiteBase(): string {
  return siteBase || location.origin
}

/** 项目的公开地址(不带末尾斜杠) */
export function siteUrl(slug: string): string {
  const base = new URL(getSiteBase())
  return `${base.protocol}//${slug}.${base.hostname}`
}

/** 子域名的后缀(含前导点),如 .app.1forgen.site —— 用于在界面上和 slug 分开展示 */
export function siteSuffix(): string {
  return '.' + new URL(getSiteBase()).hostname
}
