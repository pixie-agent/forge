#!/usr/bin/env node
/**
 * Regenerate the homepage showcase thumbnails (web/public/showcase/<slug>.webp) from the live sites.
 *
 * The landing page shows a static screenshot of each featured project by default (see
 * web/src/pages/Landing.tsx). A featured project without a screenshot falls back to the live
 * iframe preview, so run this whenever a new project is featured in the admin, or after a
 * featured site is redesigned.
 *
 * How to run (from the repository root):
 *
 *   node scripts/showcase-thumbnails.mjs                          # every project in GET /api/showcase (production)
 *   node scripts/showcase-thumbnails.mjs --env staging            # read the list from the staging API instead
 *   node scripts/showcase-thumbnails.mjs --only 75emd1b5 l71mvc27 # just these slugs
 *   node scripts/showcase-thumbnails.mjs --list                   # print slug<TAB>name and exit
 *
 * Requirements (this script adds no npm dependency and does not touch any lockfile):
 *   - A Chromium binary. The script looks in /Applications and in the Playwright browser cache
 *     (~/Library/Caches/ms-playwright); override with CHROME_PATH=/path/to/chrome.
 *   - playwright-core is used only to drive the browser. It is resolved from this repo, or set
 *     PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core.
 *   - `cwebp` on PATH (brew install webp). Without it the browser writes a JPEG instead.
 *
 * Each thumbnail is a 1200x750 desktop viewport (the framing the old 400%-scaled iframe produced),
 * encoded at or under 200 KB.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = join(ROOT, 'web', 'public', 'showcase')
const MAX_BYTES = 200 * 1024
const WIDTH = 1200
const HEIGHT = 750

// ---------- arguments ----------
const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const env = flag('--env') === 'staging' ? 'staging' : 'prod'
const listOnly = args.includes('--list')
const only = (() => {
  const i = args.indexOf('--only')
  if (i < 0) return undefined
  const rest = args.slice(i + 1)
  const end = rest.findIndex((a) => a.startsWith('--'))
  return (end < 0 ? rest : rest.slice(0, end)).filter(Boolean)
})()

const API_BASE = env === 'staging' ? 'https://app-staging.1forgen.site' : 'https://app.1forgen.site'
const SITE_BASE = env === 'staging' ? 'https://app-staging.1forgen.site' : 'https://app.1forgen.site'

// ---------- browser ----------
function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].filter(Boolean)
  for (const c of candidates) if (existsSync(c)) return c

  // Playwright keeps browsers in a versioned cache; take the newest version that has a binary.
  const cache = join(homedir(), 'Library', 'Caches', 'ms-playwright')
  if (existsSync(cache)) {
    const dirs = readdirSync(cache)
      .filter((d) => /^(chromium|chrome|chromium_headless_shell)-\d+$/.test(d))
      .sort((a, b) => Number(a.match(/\d+$/)[0]) - Number(b.match(/\d+$/)[0]))
    for (const d of dirs.reverse()) {
      for (const rel of [
        'chrome-headless-shell-mac-arm64/chrome-headless-shell',
        'chrome-headless-shell-mac-x64/chrome-headless-shell',
        'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        'chrome-linux/chrome',
        'chrome-linux64/chrome',
      ]) {
        const p = join(cache, d, rel)
        if (existsSync(p)) return p
      }
    }
  }
  return undefined
}

async function loadPlaywright() {
  // 1) an explicit directory, 2) whatever the repo can resolve (no-op unless playwright-core is installed there)
  const tries = []
  if (process.env.PLAYWRIGHT_CORE) tries.push(pathToFileURL(join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href)
  tries.push('playwright-core')
  for (const t of tries) {
    try {
      return await import(t)
    } catch {
      // try the next candidate
    }
  }
  return undefined
}

const chromePath = findChrome()
const pw = await loadPlaywright()
if (!chromePath || !pw) {
  console.error('showcase-thumbnails: need a Chromium binary and playwright-core.')
  if (!chromePath) console.error('  Chromium not found: set CHROME_PATH (/Applications and ~/Library/Caches/ms-playwright were searched).')
  if (!pw) console.error('  playwright-core not found: set PLAYWRIGHT_CORE to its package directory.')
  process.exit(1)
}

// ---------- project list ----------
const res = await fetch(`${API_BASE}/api/showcase`)
if (!res.ok) {
  console.error(`showcase-thumbnails: GET ${API_BASE}/api/showcase -> ${res.status}`)
  process.exit(1)
}
const { projects } = await res.json()
if (!Array.isArray(projects) || projects.length === 0) {
  console.error(`showcase-thumbnails: GET ${API_BASE}/api/showcase returned no projects`)
  process.exit(1)
}
if (listOnly) {
  for (const p of projects) console.log(`${p.slug}\t${p.name}`)
  process.exit(0)
}
const targets = only ? projects.filter((p) => only.includes(p.slug)) : projects
if (only) for (const s of only) if (!projects.some((p) => p.slug === s)) console.warn(`  ! ${s} is not featured on ${env}, skipping`)
if (targets.length === 0) {
  console.error('showcase-thumbnails: nothing to capture')
  process.exit(1)
}

mkdirSync(OUT_DIR, { recursive: true })
const hasCwebp = (() => {
  try {
    execFileSync('cwebp', ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()
if (!hasCwebp) console.warn('  ! cwebp not found on PATH (brew install webp): writing JPEG instead of WebP')

const browser = await pw.chromium.launch({ executablePath: chromePath, headless: true })
try {
  for (const p of targets) {
    const site = `${SITE_BASE.replace('://app', `://${p.slug}.app`)}/`
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1, locale: 'zh-CN' })
    // Note: the generated sites count a visit through their own /api/kv. A capture is one visit, like any
    // real visitor; the counters are not blocked, because a blocked request leaves a placeholder ("——")
    // in the counter and that would end up in the thumbnail.
    try {
      await page.goto(site, { waitUntil: 'networkidle', timeout: 60000 })
    } catch (e) {
      console.warn(`  ! ${p.slug}: ${String(e.message).split('\n')[0]}; capturing whatever rendered`)
    }
    // Let entrance animations finish; scroll-reveal sections below the fold stay hidden, which is fine.
    await page.waitForTimeout(2500)

    let out
    if (hasCwebp) {
      const png = join(tmpdir(), `showcase-${p.slug}.png`)
      await page.screenshot({ path: png })
      out = join(OUT_DIR, `${p.slug}.webp`)
      let q = 82
      for (;;) {
        execFileSync('cwebp', ['-quiet', '-q', String(q), '-m', '6', png, '-o', out])
        if (statSync(out).size <= MAX_BYTES || q <= 40) break
        q -= 8
        console.warn(`  ! ${p.slug}: over 200 KB at q=${q + 8}, retrying at q=${q}`)
      }
    } else {
      out = join(OUT_DIR, `${p.slug}.jpg`)
      let q = 82
      for (;;) {
        const buf = await page.screenshot({ type: 'jpeg', quality: q })
        if (buf.length <= MAX_BYTES || q <= 40) break
        q -= 8
      }
      await page.screenshot({ type: 'jpeg', quality: q, path: out })
    }
    await page.close()
    console.log(`${p.slug}\t${p.name}\t${(statSync(out).size / 1024).toFixed(0)} KB\t${site}`)
  }
} finally {
  await browser.close()
}
