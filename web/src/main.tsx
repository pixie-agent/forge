import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import CloudflareAnalytics from './components/CloudflareAnalytics'
import { I18nProvider, detectLang, preloadLang } from './lib/i18n'
import { setSiteBase } from './lib/site-url'
import { captureAcquisition } from './lib/acquisition'
// 自托管字体(不请求 Google CDN):Inter 为全局无衬线,Playfair Display + Noto Serif SC
// 是「Atelier」主题的衬线展示字体;Noto Serif SC 按 unicode-range 切片,只下载用到的字形。
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/playfair-display/500.css'
import '@fontsource/playfair-display/500-italic.css'
import '@fontsource/playfair-display/600.css'
import '@fontsource/noto-serif-sc/600.css'
import './index.css'

// 词典是按语言切分的异步 chunk:在 React 挂载之前就开始拉当前语言,少等一个往返
preloadLang(detectLang())

// 注册来源:每次页面加载都看一眼 URL 上的 utm_* 与外站 referrer,首次拿到就存、之后不覆盖。
// 必须在 React 挂载前调用 —— 访客从推广帖进来第一跳可能就是 /login?idea=...,注册前只加载这一次。
captureAcquisition()

// 平台站点基址(运行时下发,生产 / staging 共用同一份 dist):用户项目的子域名 <slug>.<平台域名> 靠它拼出来。
// 先按当前页面 host 推导兜底,配置到达后覆盖 —— 两套环境下推导值本身就是对的,所以首屏不会拼错。
setSiteBase(location.origin)
fetch('/api/auth/config')
  .then((r) => (r.ok ? (r.json() as Promise<{ site_base?: string }>) : null))
  .then((d) => setSiteBase(d?.site_base))
  .catch(() => {
    // 取不到就沿用按当前 host 推导的值
  })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <CloudflareAnalytics />
      <App />
    </I18nProvider>
  </StrictMode>
)
