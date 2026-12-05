#!/usr/bin/env node
/**
 * Capture the README screenshots (docs/images/<slug>.webp) from the live production sites.
 *
 * The repository overview (README.md / README.zh-CN.md) shows real sites built and published with
 * Forge. These are captures of the deployed pages, not mock-ups. Run this whenever a showcased
 * site is redesigned, or to add another project (add an entry to SITES below).
 *
 * How to run (from the repository root):
 *
 *   node scripts/readme-screenshots.mjs                           # every site listed below
 *   node scripts/readme-screenshots.mjs --only uf02z00r l71mvc27  # just these slugs
 *   node scripts/readme-screenshots.mjs --list                    # print slug<TAB>name<TAB>locale<TAB>url and exit
 *
 * Requirements (this script adds no npm dependency and does not touch any lockfile):
 *   - A Chromium binary. The script looks in /Applications and in the Playwright browser cache
 *     (~/Library/Caches/ms-playwright); override with CHROME_PATH=/path/to/chrome.
 *   - playwright-core is used only to drive the browser. It is resolved from this repo, or set
 *     PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core.
 *   - `cwebp` on PATH (brew install webp). Without it the browser writes a JPEG instead.
 *
 * Each capture uses a 1280x900 CSS viewport at deviceScaleFactor 2 (a 2560x1800 image), waits for
 * the page to settle, and is encoded at or under 250 KB.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = join(ROOT, 'docs', 'images')
const MAX_BYTES = 250 * 1024
const WIDTH = 1280
const HEIGHT = 900
const SCALE = 2

// Live production sites built with Forge. `slug` is both the file name and the subdomain.
// The Forge homepage follows the browser language, so it is captured in English for README.md;
// the generated sites are single-language and keep the default (zh-CN) context.
const SITES = [
  { slug: 'l71mvc27', name: '拾雾茶事', url: 'https://l71mvc27.app.1forgen.site/' },
  { slug: '75emd1b5', name: 'Folio', url: 'https://75emd1b5.app.1forgen.site/' },
  { slug: 'uf02z00r', name: '伴伴家庭机器人', url: 'https://uf02z00r.app.1forgen.site/' },
  { slug: 'app', name: 'Forge', url: 'https://app.1forgen.site/', locale: 'en-US' },
]

// ---------- arguments ----------
const args = process.argv.slice(2)
const listOnly = args.includes('--list')
const only = (() => {
  const i = args.indexOf('--only')
  if (i < 0) return undefined
  const rest = args.slice(i + 1)
  const end = rest.findIndex((a) => a.startsWith('--'))
  return (end < 0 ? rest : rest.slice(0, end)).filter(Boolean)
})()

if (listOnly) {
  for (const s of SITES) console.log(`${s.slug}\t${s.name}\t${s.locale ?? 'zh-CN'}\t${s.url}`)
  process.exit(0)
}
const targets = only ? SITES.filter((s) => only.includes(s.slug)) : SITES
if (only) for (const s of only) if (!SITES.some((t) => t.slug === s)) console.warn(`  ! ${s} is not a README showcase site, skipping`)
if (targets.length === 0) {
  console.error('readme-screenshots: nothing to capture')
  process.exit(1)
}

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
  // 1) an explicit directory, 2) whatever the repo can resolve (this script adds no dependency)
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
  console.error('readme-screenshots: need a Chromium binary and playwright-core.')
  if (!chromePath) console.error('  Chromium not found: set CHROME_PATH (/Applications and ~/Library/Caches/ms-playwright were searched).')
  if (!pw) console.error('  playwright-core not found: set PLAYWRIGHT_CORE to its package directory.')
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
  for (const site of targets) {
    const page = await browser.newPage({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: SCALE,
      locale: site.locale ?? 'zh-CN',
    })
    try {
      await page.goto(site.url, { waitUntil: 'networkidle', timeout: 60000 })
    } catch (e) {
      console.warn(`  ! ${site.slug}: ${String(e.message).split('\n')[0]}; capturing whatever rendered`)
    }
    // Let entrance animations finish before the capture.
    await page.waitForTimeout(2500)

    let out
    const png = join(tmpdir(), `readme-${site.slug}.png`)
    await page.screenshot({ path: png })
    if (hasCwebp) {
      out = join(OUT_DIR, `${site.slug}.webp`)
      let q = 82
      for (;;) {
        execFileSync('cwebp', ['-quiet', '-q', String(q), '-m', '6', png, '-o', out])
        if (statSync(out).size <= MAX_BYTES || q <= 40) break
        q -= 8
        console.warn(`  ! ${site.slug}: over 250 KB at q=${q + 8}, retrying at q=${q}`)
      }
    } else {
      out = join(OUT_DIR, `${site.slug}.jpg`)
      await page.screenshot({ type: 'jpeg', quality: 82, path: out })
    }
    await page.close()
    console.log(`${site.slug}\t${site.name}\t${(statSync(out).size / 1024).toFixed(0)} KB\t${site.url}`)
  }
} finally {
  await browser.close()
}
