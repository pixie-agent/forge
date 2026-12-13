/**
 * IndexNow(见 docs/FORGE2.md §30):Bing、Yandex 等搜索引擎支持的开放协议 —— 站点在自己的域名下
 * 放一个密钥文件,再向搜索引擎的接口 POST 一份地址列表,提示它们尽快来抓取。不需要账号,也不需要
 * 登录站长平台。
 *
 * 这个模块提供两样东西:
 *   1. `indexNowRoutes`:GET /<key>.txt —— 返回纯文本的 key 本身,作为「这个域名归我所有」的证明
 *   2. `submitToIndexNow(env, host, urls)`:向 api.indexnow.org 提交地址;由 sitemap.xml 的处理函数调用
 *
 * 密钥来自环境变量 INDEXNOW_KEY(两个环境的值不同),不写在代码里。没有配置时:密钥文件不存在
 * (请求照常落到后面的路由),提交函数什么都不做、也不报错。
 */

import { Hono } from 'hono'
import type { Env } from '../types'

/** IndexNow 协议接口(Bing / Yandex 等共用同一个入口) */
const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow'

/** 只有这个 Host 上的请求才会真正提交:staging(app-staging.1forgen.site)、workers.dev、本地
 *  一律不提交,避免把测试环境的地址交给搜索引擎。 */
const SUBMIT_HOST = 'app.1forgen.site'

/** 同一个 Worker 实例内两次提交之间的最小间隔 */
const SUBMIT_INTERVAL_MS = 6 * 60 * 60 * 1000

/** 上一次提交的时刻(模块级变量,只对当前 Worker 实例有效;实例回收后归零,不做持久化)。
 *  初值 NaN 表示「本实例还没提交过」:任何数与 NaN 相减仍是 NaN,NaN < n 为 false,所以首次一定放行。 */
let lastSubmitAt = Number.NaN

/** Host 头可能带端口(本地开发)或大小写不一,比较前统一成小写主机名 */
function normalizeHost(host: string): string {
  return host.split(':')[0].trim().toLowerCase()
}

/**
 * 向 IndexNow 提交一批地址。永不抛出:网络错误或非 2xx 响应只记一条日志,不影响触发它的请求。
 *
 * 返回是否发出了请求并拿到成功响应(200 或 202)。以下情况直接返回 false、不发请求:
 * 没有配置 INDEXNOW_KEY、请求的 Host 不是生产域名、地址列表为空、本 Worker 实例 6 小时内已经提交过。
 * `now` 只用于测试时注入时间。
 */
export async function submitToIndexNow(env: Env, host: string, urls: string[], now: number = Date.now()): Promise<boolean> {
  const key = env.INDEXNOW_KEY
  // 没有密钥 → 功能整体关闭,不报错
  if (!key) return false
  // 只在生产域名上提交(staging 与本地直接返回)
  if (normalizeHost(host) !== SUBMIT_HOST) return false
  if (urls.length === 0) return false
  // 同一实例限频:判断通过后立刻占位,并发的多次 sitemap.xml 请求只会提交一次。
  // 失败不回退时间戳:失败的提交同样占用这次的限频窗口,避免接口持续故障时每次请求都去重试。
  if (now - lastSubmitAt < SUBMIT_INTERVAL_MS) return false
  lastSubmitAt = now

  const body = JSON.stringify({
    host: SUBMIT_HOST,
    key,
    keyLocation: `https://${SUBMIT_HOST}/${key}.txt`,
    urlList: urls,
  })
  let status = 0
  try {
    const res = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body,
      signal: AbortSignal.timeout(10_000),
    })
    status = res.status
  } catch (err) {
    console.warn('[indexnow] submit failed', urls.length, err instanceof Error ? err.message : String(err))
    return false
  }
  // 200 与 202 都表示已被接受;其它状态码(400 参数错误 / 403 密钥不匹配 / 422 地址不属于本 Host)只记日志
  if (status === 200 || status === 202) {
    console.log('[indexnow] submitted', urls.length, status)
    return true
  }
  console.warn('[indexnow] submit rejected', urls.length, status)
  return false
}

/**
 * 用户站点的 IndexNow 提交(<slug>.app.1forgen.site、自定义域名;docs/FORGE2.md §32)。
 * 与平台主域的 `submitToIndexNow` 分开:触发点不同(publish 与站点自己的 sitemap.xml),
 * 限频也按 host 各自计数 —— 一个站发布不应该把别的站的提交窗口顶掉。
 *
 * 密钥文件同样要在该站点自己的域名下可访问:serve() 对 live 站点响应 GET /<key>.txt。
 * staging(vars.ENVIRONMENT=staging)一律不提交,避免把测试地址交给搜索引擎。
 */
const lastSiteSubmitAt = new Map<string, number>()

export async function submitSiteToIndexNow(
  env: Env,
  host: string,
  url: string,
  now: number = Date.now()
): Promise<boolean> {
  const key = env.INDEXNOW_KEY
  if (!key || !url) return false
  // 只在生产环境提交
  if (env.ENVIRONMENT) return false
  const site = normalizeHost(host)
  if (!site) return false
  const last = lastSiteSubmitAt.get(site) ?? Number.NaN
  if (now - last < SUBMIT_INTERVAL_MS) return false
  lastSiteSubmitAt.set(site, now)

  const body = JSON.stringify({
    host: site,
    key,
    keyLocation: `https://${site}/${key}.txt`,
    urlList: [url],
  })
  let status = 0
  try {
    const res = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body,
      signal: AbortSignal.timeout(10_000),
    })
    status = res.status
  } catch (err) {
    console.warn('[indexnow] site submit failed', site, err instanceof Error ? err.message : String(err))
    return false
  }
  if (status === 200 || status === 202) {
    console.log('[indexnow] site submitted', site, status)
    return true
  }
  console.warn('[indexnow] site submit rejected', site, status)
  return false
}

/**
 * GET /<key>.txt:密钥文件。key 就是环境变量 INDEXNOW_KEY 的值,所以每个环境各有一个这样的地址。
 * 路径在模块加载时拿不到环境变量,所以这里注册一个单段路径的通配处理:命中当前环境的密钥文件就返回
 * key 本身,其余路径调用 next() 原样交给后面的路由(robots.txt、场景页、SPA 兜底、/s/、/p/ 都不受影响)。
 * 没有配置密钥时,这条路由对任何路径都不响应。
 */
export function indexNowRoutes(): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>()
  app.get('/*', (c, next) => {
    const key = c.env.INDEXNOW_KEY
    if (!key || c.req.path !== `/${key}.txt`) return next()
    return c.text(key, 200, { 'Content-Type': 'text/plain; charset=utf-8' })
  })
  return app
}
