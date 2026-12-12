/**
 * "Built with Forge" / 「由 Forge 生成」: the small link back to the platform in the corner of a published site
 * (docs/FORGE2.md §31).
 *
 * Who gets it — all three must hold, and they are checked on every HTML response:
 *   1. the switch is on (`SITE_BADGE` var: unset = on, `off` = off; one line of config, no code change);
 *   2. the project was published, or re-published, after the feature shipped. Every publish writes
 *      `projects.last_published_at`; NULL means "published before this existed and never re-published", and
 *      those pages are served exactly as before;
 *   3. the owner has never paid: no `orders.status = 'paid'` row and no `subscriptions.status = 'active'` row.
 *
 * The link carries the platform's usual first-touch UTM (`web/src/lib/acquisition.ts`), so a visitor who signs up
 * after clicking it is stored with `users.signup_source = 'site-badge'`.
 *
 * How it is added: the Worker appends the badge to the HTML it is already assembling for the page. Nothing is
 * stored in the artifact, so it can be switched on or off per environment and follows the owner's payment state
 * without a re-publish. Entry HTML is served with `Cache-Control: no-store` and the immutable `assets/` files are
 * not touched, so no cache is invalidated.
 *
 * This module has no runtime imports on purpose: `scripts/verify/site-badge.test.ts` loads it directly in Node.
 */

/** `utm_source` of visitors who arrive through the badge; the admin dashboard groups signups by this value */
export const SITE_BADGE_SOURCE = 'site-badge'

/** Element id and tag name of the injected host; the script below finds it by id */
const HOST_ID = 'forge-badge'

/** Distance from the viewport edge, in px (also baked into the no-JS fallback style) */
const GAP = 8

/** Light page → translucent white pill with dark text; dark page → the reverse. Order matches KEYS below. */
const LIGHT = ['rgba(255,255,255,.72)', 'rgba(23,23,26,.66)', 'rgba(255,255,255,.9)', 'rgba(23,23,26,.9)', 'rgba(0,0,0,.08)', 'rgba(59,91,253,.9)']
const DARK = ['rgba(20,20,24,.6)', 'rgba(255,255,255,.72)', 'rgba(20,20,24,.82)', 'rgba(255,255,255,.95)', 'rgba(255,255,255,.12)', 'rgba(129,140,248,.9)']

/** Badge text by the page's own `<html lang>`: Chinese for anything starting with `zh`, English for everything else */
const TEXT_ZH = '由 Forge 生成'
const TEXT_OTHER = 'Built with Forge'

/** On a scroll frame the page gets a full look at most this often (ms); the corners under the badge are sampled every frame */
const SCROLL_SCAN_MS = 120

/** Off switches accepted in the `SITE_BADGE` var; anything else (including unset) means on */
const OFF = new Set(['off', '0', 'false', 'no'])

export function siteBadgeEnabled(env: { SITE_BADGE?: string }): boolean {
  return !OFF.has((env.SITE_BADGE ?? '').trim().toLowerCase())
}

/** The link target: the platform home page with the fixed UTM. `platformOrigin` is the platform's own origin. */
export function siteBadgeUrl(platformOrigin: string): string {
  return `${platformOrigin}/?utm_source=${SITE_BADGE_SOURCE}&utm_medium=referral&utm_campaign=built-with`
}

/**
 * Whether this project's live pages currently carry the badge (rule 2 and 3 of the module comment).
 * Never throws: without the column (migration not run yet) or on a database hiccup the page is served without
 * the badge — the badge must not be able to break page serving.
 */
export async function siteBadgeDue(db: D1Database, projectId: string): Promise<boolean> {
  try {
    const row = await db
      .prepare(
        `SELECT p.last_published_at IS NOT NULL AS published_since_launch,
                NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id = p.user_id AND o.status = 'paid') AS never_paid,
                NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = p.user_id AND s.status = 'active') AS no_active_plan
           FROM projects p
          WHERE p.id = ?`
      )
      .bind(projectId)
      .first<{ published_since_launch: number; never_paid: number; no_active_plan: number }>()
    return Boolean(row?.published_since_launch && row.never_paid && row.no_active_plan)
  } catch (err) {
    console.warn(`[site-badge] eligibility lookup failed for ${projectId}: ${err instanceof Error ? err.message : String(err)}`)
    return false
  }
}

/** `<html lang>` of the page; null when absent */
function pageLang(html: string): string | null {
  const m = /<html[^>]*\slang\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(html)
  return m ? (m[1] ?? m[2] ?? m[3] ?? '').trim().toLowerCase() || null : null
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Client side of the badge. Without it the badge still works (the static fallback below); the script only
 * makes it behave well on pages it did not design:
 *
 *   - Style isolation: the link is moved into a closed shadow root, so the site's CSS and scripts cannot restyle
 *     or scan it, and the site's own stylesheets are not affected by the badge.
 *   - Placement: the badge sits in the bottom-right corner. If a floating element of the site (fixed, or a sticky
 *     bar pressed against an edge: a chat button, a back-to-top button, a cookie banner, a toast) overlaps it, the
 *     badge moves up along the edge until it no longer does; if that would push it more than 45% of the viewport
 *     height, it tries the bottom-left corner; if neither works (a modal, a drawer or a cookie wall is open) it
 *     disappears until the overlay is gone. Elements in normal flow do not count: page content scrolls beneath a
 *     fixed badge by design. Floating elements are found by comparing boxes — every element's rect against the
 *     badge's — so even an overlap of a few pixels is seen; what is found is confirmed by hit-testing, and five
 *     sample points under the badge catch what has no box in this document (content inside shadow roots).
 *   - Colour: the badge reads the background under itself and picks a light or a dark pill, so it stays legible
 *     and quiet on both. Photos and gradients are left alone (the current colour is kept).
 *
 * It re-runs on load, resize, scroll, whenever the page adds, removes, shows or hides elements, and when a CSS
 * transition or animation starts or ends, plus a few timed follow-ups. A full look costs one rect per element on
 * the page (about 1 ms on a 1,200-element site); scroll frames only sample the five points and take a full look
 * a few times a second. Everything is wrapped so a failure leaves the static badge in place instead of throwing
 * into the page.
 */
const SCRIPT = String.raw`(function () {
  var h = document.getElementById('${HOST_ID}'), a = h && h.firstElementChild
  if (!h || h.tagName !== 'FORGE-BADGE' || !a || !h.attachShadow || !document.body) return
  var GAP = ${GAP}, MAX = 0.45, DELAYS = [400, 1200, 4000]
  var KEYS = ['--b', '--f', '--bh', '--fh', '--e', '--o']
  var COLORS = ${JSON.stringify({ light: LIGHT, dark: DARK })}
  var theme = '', timers = [], queued = false, scanning = false, scanned = 0, width = 0, height = 0
  try {
    var css = document.createElement('style')
    css.textContent = 'a{all:initial;display:inline-flex;align-items:center;height:24px;padding:0 9px;border-radius:999px;background:var(--b);color:var(--f);font:500 11px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"PingFang SC","Microsoft YaHei",sans-serif;letter-spacing:.01em;white-space:nowrap;cursor:pointer;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);box-shadow:inset 0 0 0 1px var(--e);transition:background-color .25s,color .25s}a:hover{background:var(--bh);color:var(--fh);text-decoration:underline}a:focus-visible{outline:2px solid var(--o);outline-offset:2px}'
    var root = h.attachShadow({ mode: 'closed' })
    root.appendChild(css)
    root.appendChild(a)
    a.removeAttribute('style')
  } catch (e) {
    return
  }
  function set(name, value) {
    h.style.setProperty(name, value, 'important')
  }
  function box(el) {
    return el.getBoundingClientRect()
  }
  function onScreen(r) {
    return r.width >= 1 && r.height >= 1 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight
  }
  function meets(p, q) {
    return p.left < q.right && p.right > q.left && p.top < q.bottom && p.bottom > q.top
  }
  // A scroll container that is the page itself (an app shell), not an overlay: it holds over two thirds of the page
  function shell(el, cs) {
    var r = document.getElementById('root')
    if (r && el !== r && el.contains(r)) return true
    return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1 && el.getElementsByTagName('*').length * 3 > document.body.getElementsByTagName('*').length * 2
  }
  // A sticky element only floats once it is pressed against the edge it sticks to
  function pinned(el, cs) {
    var r = box(el), t = parseFloat(cs.top), b = parseFloat(cs.bottom)
    return (!isNaN(t) && r.top <= t + 1) || (!isNaN(b) && r.bottom >= innerHeight - b - 1)
  }
  // The fixed or pinned-sticky ancestor el floats with; null when el is ordinary page content
  function floating(el, memo, cs) {
    if (!el || el === document.body || el === h) return null
    if (memo.has(el)) return memo.get(el)
    cs = cs || getComputedStyle(el)
    var pos = cs.position, f
    if (+cs.opacity < 0.05) f = null
    else if (pos !== 'fixed' && pos !== 'sticky') f = floating(el.parentElement, memo)
    else if (+cs.zIndex < 0 || (pos === 'fixed' ? shell(el, cs) : !pinned(el, cs))) f = floating(el.parentElement, memo)
    else f = el
    memo.set(el, f)
    return f
  }
  // Everything floating in the viewport: one rect per element on the page, a computed style only for those on screen
  function floats() {
    var out = [], memo = new WeakMap(), all = document.body.getElementsByTagName('*'), i, el, r, cs, f
    for (i = 0; i < all.length; i++) {
      el = all[i]
      if (el === h || !onScreen(r = box(el))) continue
      cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue
      f = floating(el, memo, cs)
      if (f) out.push({ r: r, f: f })
    }
    return { list: out, memo: memo }
  }
  // The floating element on top at (x, y); null when the point shows ordinary page content
  function hit(x, y, memo) {
    var stack = document.elementsFromPoint(x, y)
    for (var j = 0; j < stack.length; j++) {
      if (stack[j] === h) continue
      return floating(stack[j], memo)
    }
    return null
  }
  // Top edge of what the badge would cover at a position; Infinity when nothing floats there
  function obstacle(rect, found) {
    var top = Infinity, list = found.list, memo = found.memo, i, o
    for (i = 0; i < list.length; i++) {
      o = list[i]
      if (!meets(o.r, rect)) continue
      // Confirm the overlap is visible (not clipped away): what is on top at the middle of it?
      o = hit((Math.max(o.r.left, rect.left) + Math.min(o.r.right, rect.right)) / 2, (Math.max(o.r.top, rect.top) + Math.min(o.r.bottom, rect.bottom)) / 2, memo)
      if (o) top = Math.min(top, box(o).top)
    }
    if (top !== Infinity) return top
    // Corners and centre: what has no box in this document (content inside shadow roots)
    var x1 = rect.left + 1, x2 = rect.right - 1, y1 = rect.top + 1, y2 = rect.bottom - 1, xm = (rect.left + rect.right) / 2, ym = (rect.top + rect.bottom) / 2
    var pts = [x1, y1, x2, y1, x1, y2, x2, y2, xm, ym]
    for (i = 0; i < pts.length; i += 2) {
      o = hit(pts[i], pts[i + 1], memo)
      if (o) top = Math.min(top, box(o).top)
    }
    return top
  }
  function luminance(x, y) {
    var els = document.elementsFromPoint(x, y)
    for (var i = 0; i < els.length; i++) {
      var el = els[i]
      if (el === h) continue
      if (/^(IMG|VIDEO|CANVAS|SVG|PICTURE|IFRAME)$/.test(el.tagName)) return null
      var cs = getComputedStyle(el)
      if (cs.backgroundImage !== 'none') return null
      var c = cs.backgroundColor.match(/[\d.]+/g)
      if (c && (c.length < 4 || +c[3] > 0.5)) {
        var v = c.slice(0, 3).map(function (n) {
          n = +n / 255
          return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4)
        })
        return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
      }
    }
    return 1
  }
  function repaint() {
    var r = box(h)
    var l = luminance(r.left + r.width / 2, r.top + r.height / 2)
    if (l === null && theme) return
    var next = l === null ? 'dark' : l > 0.45 ? 'light' : l < 0.3 ? 'dark' : theme || 'dark'
    if (next === theme) return
    theme = next
    for (var i = 0; i < KEYS.length; i++) h.style.setProperty(KEYS[i], COLORS[theme][i], 'important')
  }
  // Full = look over the whole page. Otherwise (a scroll frame) only sample under the badge: fixed things do not
  // move when the page scrolls, so unless something is there now the position still holds.
  function place(full) {
    queued = false
    var vh = innerHeight, base = GAP, ok = false, r, top, bottom, side, pass, found
    var hidden = h.style.display === 'none'
    if (!full && (width || !hidden)) {
      r = hidden ? { left: innerWidth - GAP - width, right: innerWidth - GAP, top: innerHeight - GAP - height, bottom: innerHeight - GAP } : box(h)
      var free = obstacle(r, { list: [], memo: new WeakMap() }) === Infinity
      // Shown and nothing under it: the position still holds. Hidden and its corner is clear again: look properly.
      if (free !== hidden) {
        if (!hidden) repaint()
        return
      }
    }
    found = floats()
    scanned = Date.now()
    // Nothing is painted in the middle of a script, so the badge can be shown for measuring and hidden after.
    // display, not visibility: the link's own style resets inherited properties, so visibility would not reach it.
    set('display', 'block')
    function inset(px) {
      return 'calc(' + px + 'px + env(safe-area-inset-bottom,0px))'
    }
    for (side = 0; side < 2 && !ok; side++) {
      set('right', side ? 'auto' : GAP + 'px')
      set('left', side ? GAP + 'px' : 'auto')
      set('bottom', inset(base))
      for (pass = 0; pass < 4; pass++) {
        r = box(h)
        top = obstacle(r, found)
        if (top === Infinity) {
          ok = true
          break
        }
        bottom = vh - top + GAP
        if (bottom - base > vh * MAX) break
        set('bottom', inset(bottom))
      }
    }
    set('display', ok ? 'block' : 'none')
    if (ok) {
      width = r.width
      height = r.height
      repaint()
    }
  }
  function run() {
    try {
      place(scanning)
    } catch (e) {}
    scanning = false
  }
  function schedule(full) {
    scanning = scanning || full
    if (queued) return
    queued = true
    requestAnimationFrame(run)
  }
  function follow() {
    while (timers.length) clearTimeout(timers.pop())
    for (var i = 0; i < DELAYS.length; i++) timers.push(setTimeout(runFull, DELAYS[i]))
  }
  function runFull() {
    scanning = true
    run()
  }
  scanning = true
  run()
  try {
    addEventListener('resize', function () {
      schedule(true)
    })
    // A scroll frame only samples under the badge; the full look at most every ${SCROLL_SCAN_MS} ms is what
    // catches sticky bars becoming stuck. Capture: inner scroll containers fire scroll events that do not bubble.
    var scrolled = function () {
      schedule(Date.now() - scanned >= ${SCROLL_SCAN_MS})
    }
    document.addEventListener('scroll', scrolled, { capture: true, passive: true })
    addEventListener('load', function () {
      follow()
    })
    new MutationObserver(function (records) {
      // Elements added or removed can be anything: a full look at once. A class or style change (pages rewrite
      // styles on every frame of a JS-driven animation) only re-checks the corner; the follow-ups look fully.
      var full = false
      for (var i = 0; i < records.length; i++) if (records[i].type !== 'attributes') full = true
      schedule(full)
      follow()
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] })
    // Floating things often slide or fade in: follow the transition from its start to its end
    var moving = function (e) {
      if (e.target !== h) {
        schedule(true)
        follow()
      }
    }
    var events = ['transitionrun', 'transitionend', 'transitioncancel', 'animationstart', 'animationend', 'animationcancel']
    for (var i = 0; i < events.length; i++) document.addEventListener(events[i], moving, true)
  } catch (e) {}
})()`

/**
 * The badge markup: a fixed host in the bottom-right corner containing a normally styled link (the no-JS
 * fallback), followed by the script that upgrades it. `text` is either {@link TEXT_ZH} or {@link TEXT_OTHER}.
 */
export function siteBadgeHtml(text: string, url: string): string {
  const font =
    "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,'PingFang SC','Microsoft YaHei',sans-serif"
  const host =
    `<forge-badge id="${HOST_ID}" style="all:initial!important;display:block!important;position:fixed!important;` +
    `z-index:2147483647!important;right:${GAP}px!important;bottom:calc(${GAP}px + env(safe-area-inset-bottom,0px))!important">`
  const link =
    `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer" style="all:initial!important;display:inline-flex!important;` +
    'align-items:center!important;height:24px!important;padding:0 9px!important;border-radius:999px!important;' +
    `background:${DARK[0]}!important;color:${DARK[1]}!important;font:500 11px/1 ${font}!important;letter-spacing:.01em!important;` +
    `white-space:nowrap!important;text-decoration:none!important;cursor:pointer!important;-webkit-backdrop-filter:blur(8px)!important;` +
    `backdrop-filter:blur(8px)!important;box-shadow:inset 0 0 0 1px ${DARK[4]}!important">${text}</a>`
  return `${host}${link}</forge-badge><script>${SCRIPT}</script>`
}

/**
 * Add the badge in front of `</body>` (or at the end when there is none). The wording follows the page's own
 * `<html lang>`: 「由 Forge 生成」 when it starts with `zh`, "Built with Forge" for every other language.
 */
export function injectSiteBadge(html: string, url: string): string {
  const badge = siteBadgeHtml(pageLang(html)?.startsWith('zh') ? TEXT_ZH : TEXT_OTHER, url)
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${badge}</body>`) : html + badge
}
