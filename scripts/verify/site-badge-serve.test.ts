/**
 * "Built with Forge" link: the serving path end to end (`node --test scripts/verify/site-badge-serve.test.ts`).
 *
 * `site-badge.test.ts` covers the rule itself; this one covers where it is wired in. It runs the real
 * `src/routes/serve.ts` — bundled with esbuild, which comes with wrangler, because its imports carry no file
 * extensions — against an in-memory SQLite standing in for D1 and an in-memory object store standing in for R2.
 *
 * Covered: a re-published free site carries the link exactly once, in front of </body>, with unchanged headers;
 * paid owners, pre-launch sites, the switch, static assets and draft previews do not; exactly one eligibility query
 * per page view; and a failing lookup never breaks page serving.
 */

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import test from 'node:test'

const root = fileURLToPath(new URL('../..', import.meta.url))
const SCHEMA = readFileSync(join(root, 'db/schema.sql'), 'utf8')
const MIGRATION = readFileSync(join(root, 'db/schema.migrate-site-badge.sql'), 'utf8')
const ORIGIN = 'https://app.1forgen.site'
/** What a generated site's entry looks like in storage, before the Worker adds anything */
const PAGE = '<!doctype html>\n<html lang="zh-CN">\n  <head>\n    <title>Site</title>\n  </head>\n  <body>\n    <div id="root"></div>\n  </body>\n</html>\n'
const SCRIPT = 'console.log("site")\n'
const BADGE = '<forge-badge id="forge-badge"'
const SANDBOX = 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-popups-to-escape-sandbox'
const UTM = 'utm_source=site-badge&amp;utm_medium=referral&amp;utm_campaign=built-with'

type Fetch = (request: Request, env: unknown, ctx: unknown) => Promise<Response>
type Worker = { live: { fetch: Fetch }; serveRoutes: { fetch: Fetch }; markPublished: (db: unknown, id: string, version: number) => Promise<void>; signPreviewToken: (env: unknown, id: string, version: number) => Promise<string> }

/** The Worker's own entry order: project hosts ask the site server first, everything else is the platform */
const ENTRY = [
  "import { Hono } from 'hono'",
  "import { serveSubdomain } from './src/routes/serve'",
  "export const live = new Hono().all('*', (c) => serveSubdomain(c) ?? c.text('platform', 404))",
  "export { markPublished } from './src/lib/publish'",
  "export { serveRoutes } from './src/routes/serve'",
  "export { signPreviewToken } from './src/lib/artifacts'",
].join('\n')

const dir = mkdtempSync(join(tmpdir(), 'forge-site-badge-'))
const bundle = join(dir, 'serve.mjs')
await build({ stdin: { contents: ENTRY, resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', outfile: bundle, logLevel: 'silent' })
const worker: Worker = await import(bundle)
rmSync(dir, { recursive: true, force: true })

/** The slice of D1 the serving path uses: prepare().bind().first() / .all() / .run(). Every statement is logged. */
function d1(sqlite: DatabaseSync, log: string[]): unknown {
  const wrap = (sql: string, args: unknown[]) => ({
    first: async () => (log.push(sql), sqlite.prepare(sql).get(...(args as never[])) ?? null),
    all: async () => (log.push(sql), { success: true, results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => (log.push(sql), { success: true, meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } }),
  })
  return { prepare: (sql: string) => ({ ...wrap(sql, []), bind: (...args: unknown[]) => wrap(sql, args) }) }
}

interface World {
  env: Record<string, unknown>
  sqlite: DatabaseSync
  log: string[]
  run: (sql: string, ...args: unknown[]) => void
}

/** One platform with two owners (one has paid), three published sites and a build in storage */
function world(vars: Record<string, unknown> = {}): World {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(SCHEMA)
  const log: string[] = []
  const env: Record<string, unknown> = {
    DB: d1(sqlite, log),
    ARTIFACTS: {
      // p/<project>/v/<version>/<file>: the entry page and one hashed script
      get: async (key: string) => {
        const text = key.endsWith('index.html') ? PAGE : key.endsWith('.js') ? SCRIPT : null
        if (text === null) return null
        const bytes = new TextEncoder().encode(text)
        return { text: async () => text, body: new Blob([bytes]).stream(), size: bytes.length }
      },
    },
    PUBLIC_BASE_URL: ORIGIN,
    AGENT_SECRET: 'test-secret',
    SITE_BADGE: 'on',
    ...vars,
  }
  const run = (sql: string, ...args: unknown[]) => void sqlite.prepare(sql).run(...(args as never[]))
  run("INSERT INTO users (id, email, password_hash) VALUES ('u-free', 'free@example.com', 'x')")
  run("INSERT INTO users (id, email, password_hash) VALUES ('u-paid', 'paid@example.com', 'x')")
  run("INSERT INTO orders (id, user_id, provider, provider_ref, amount_minor, credits, status) VALUES ('o-paid', 'u-paid', 'creem', 'ref-paid', 900, 20, 'paid')")
  const sites: [string, string][] = [
    ['p-new', 'u-free'],
    ['p-old', 'u-free'],
    ['p-paid', 'u-paid'],
  ]
  for (const [id, user] of sites) {
    // Published long before the link existed, like every project that is live today
    run("INSERT INTO projects (id, user_id, slug, name, status, published_version, published_at) VALUES (?, ?, ?, 'Site', 'published', 1, '2026-10-01 08:00:00')", id, user, id)
    const manifest = JSON.stringify({ entry: 'index.html', files: [{ path: 'index.html' }, { path: 'assets/index-abc.js' }] })
    run("INSERT INTO versions (id, project_id, version_no, src_json, manifest_json) VALUES (?, ?, 1, '{}', ?)", `v-${id}`, id, manifest)
  }
  return { env, sqlite, log, run }
}

const ctx = { passThroughOnException() {}, waitUntil() {}, props: {} }
/** A request as the Worker receives it (Node's Request does not add the Host header by itself); warnings are collected */
async function get(env: Record<string, unknown>, url: string): Promise<{ res: Response; html: string; warnings: string[] }> {
  const warnings: string[] = []
  const quiet = console.warn
  console.warn = (msg: string) => warnings.push(msg)
  try {
    const request = new Request(url, { headers: { host: new URL(url).host } })
    const res = url.includes('/p/') ? await worker.serveRoutes.fetch(request, env, ctx) : await worker.live.fetch(request, env, ctx)
    return { res, html: await res.text(), warnings }
  } finally {
    console.warn = quiet
  }
}
const site = (slug: string) => `${slug}.app.1forgen.site`

test('a free site published after the feature shipped: the live page carries the link once, the rest is untouched', async () => {
  const free = world()
  const off = world({ SITE_BADGE: 'off' })
  // Same project, same stored build; the only difference is the switch
  await worker.markPublished(free.env.DB, 'p-new', 1)
  await worker.markPublished(off.env.DB, 'p-new', 1)
  const { res, html } = await get(free.env, `https://${site('p-new')}/`)
  const plain = (await get(off.env, `https://${site('p-new')}/`)).html

  assert.equal(res.status, 200)
  assert.equal(html.split(BADGE).length, 2, 'exactly one badge')
  const start = html.indexOf(BADGE)
  const end = html.indexOf('</script></body>') + '</script>'.length
  assert.ok(start < html.indexOf('</body>'), 'in front of </body>')
  assert.equal(html.slice(0, start), plain.slice(0, plain.lastIndexOf('</body>')), 'everything before the badge is the page as served without the link')
  assert.equal(html.slice(end), plain.slice(plain.lastIndexOf('</body>')), 'everything after it too')
  assert.ok(html.includes(`<a href="${ORIGIN}/?${UTM}" target="_blank" rel="noopener noreferrer"`), 'opens the platform home page in a new tab with the UTM')
  assert.ok(html.includes('由 Forge 生成</a>'), 'wording follows the page\'s own <html lang="zh-CN">')
})

test('headers of the live page are the same with and without the link', async () => {
  const free = world()
  const off = world({ SITE_BADGE: 'off' })
  await worker.markPublished(free.env.DB, 'p-new', 1)
  await worker.markPublished(off.env.DB, 'p-new', 1)
  const withLink = (await get(free.env, `https://${site('p-new')}/`)).res
  const without = (await get(off.env, `https://${site('p-new')}/`)).res
  assert.equal(withLink.headers.get('content-security-policy'), SANDBOX)
  assert.equal(withLink.headers.get('cache-control'), 'no-store')
  assert.equal(withLink.headers.get('content-type'), 'text/html; charset=utf-8')
  assert.equal(withLink.headers.get('access-control-allow-origin'), '*')
  assert.deepEqual([...withLink.headers], [...without.headers])
})

test('who does not carry it: paid owners, sites published before the feature, the switch off', async () => {
  const { env, run } = world()
  await worker.markPublished(env.DB, 'p-new', 1)
  await worker.markPublished(env.DB, 'p-paid', 1)
  const withLink = (await get(env, `https://${site('p-new')}/`)).html

  // A site newly published by a paying customer: no link
  assert.ok(!(await get(env, `https://${site('p-paid')}/`)).html.includes('forge-badge'))

  // The same eligible site, right after its owner pays: no link on the next page view, no re-publish
  run("INSERT INTO orders (id, user_id, provider, provider_ref, amount_minor, credits, status) VALUES ('o1', 'u-free', 'creem', 'ref-1', 900, 20, 'pending')")
  assert.ok((await get(env, `https://${site('p-new')}/`)).html.includes(BADGE), 'a pending order is not a payment')
  run("UPDATE orders SET status = 'paid' WHERE id = 'o1'")
  assert.ok(!(await get(env, `https://${site('p-new')}/`)).html.includes('forge-badge'))
  run("UPDATE orders SET status = 'refunded' WHERE id = 'o1'")
  assert.equal((await get(env, `https://${site('p-new')}/`)).html, withLink, 'a refunded order no longer counts as paid')

  // An active subscription, including one granted from the admin console
  run("INSERT INTO subscriptions (id, user_id, provider, catalog_id, status) VALUES ('sub-1', 'u-free', 'manual', 'plan_plus', 'active')")
  assert.ok(!(await get(env, `https://${site('p-new')}/`)).html.includes('forge-badge'))

  // The owner's other site, published before the feature shipped and never re-published
  assert.ok(!(await get(env, `https://${site('p-old')}/`)).html.includes('forge-badge'))
})

test('the switch off: the page is exactly the page without the link', async () => {
  const off = world({ SITE_BADGE: 'off' })
  await worker.markPublished(off.env.DB, 'p-new', 1)
  const { html, warnings } = await get(off.env, `https://${site('p-new')}/`)
  assert.ok(!html.includes('forge-badge'))
  assert.ok(!html.includes('utm_source=site-badge'))
  assert.equal(warnings.length, 0)
})

test('static assets and draft previews never carry it and never trigger the lookup', async () => {
  const { env, log } = world()
  await worker.markPublished(env.DB, 'p-new', 1)

  log.length = 0
  const asset = await get(env, `https://${site('p-new')}/assets/index-abc.js`)
  assert.equal(asset.html, SCRIPT, 'the asset body is passed through')
  assert.equal(asset.res.headers.get('cache-control'), 'public, max-age=31536000, immutable')
  assert.ok(!log.some((q) => q.includes('last_published_at')), `no eligibility query; saw: ${log.join(' | ')}`)

  log.length = 0
  const token = await worker.signPreviewToken(env, 'p-new', 1)
  const preview = await get(env, `${ORIGIN}/p/${token}/`)
  assert.equal(preview.res.status, 200)
  assert.ok(preview.html.includes('__FORGE_ENV__="draft"'), 'it is the draft preview of the same project')
  assert.ok(!preview.html.includes('forge-badge'))
  assert.ok(!log.some((q) => q.includes('last_published_at')), `no eligibility query; saw: ${log.join(' | ')}`)

  // A path the build does not contain falls back to the entry, which carries the link like the entry does
  assert.ok((await get(env, `https://${site('p-new')}/some/deep/route`)).html.includes(BADGE))
})

test('cost: one eligibility query per page view, and the link follows the environment', async () => {
  const staging = world({ PUBLIC_BASE_URL: 'https://app-staging.1forgen.site' })
  await worker.markPublished(staging.env.DB, 'p-new', 1)
  staging.log.length = 0
  const { html } = await get(staging.env, 'https://p-new.app-staging.1forgen.site/')
  assert.equal(staging.log.filter((q) => q.includes('last_published_at')).length, 1, staging.log.join(' | '))
  assert.ok(html.includes('https://app-staging.1forgen.site/?utm_source=site-badge'), 'the link points at the platform of the same environment')
})

test('a failing lookup never breaks page serving', async () => {
  // Worker deployed before the migration: pages are served, without the link
  const early = world()
  early.sqlite.exec('ALTER TABLE projects DROP COLUMN last_published_at')
  const page = await get(early.env, `https://${site('p-old')}/`)
  assert.equal(page.res.status, 200)
  assert.ok(!page.html.includes('forge-badge'))
  assert.equal(page.warnings.length, 1)
  assert.match(page.warnings[0], /no such column/i)
  // Publishing is not protected this way, which is why the migration has to run first
  await assert.rejects(worker.markPublished(early.env.DB, 'p-old', 1), /no such column/i)

  // Database error on the lookup of a site that is eligible
  const { env } = world()
  await worker.markPublished(env.DB, 'p-new', 1)
  const db = env.DB as { prepare: (sql: string) => unknown }
  const prepare = db.prepare.bind(db)
  db.prepare = (sql: string) => {
    if (sql.includes('last_published_at')) throw new Error('D1_ERROR: network')
    return prepare(sql)
  }
  const served = await get(env, `https://${site('p-new')}/`)
  assert.equal(served.res.status, 200)
  assert.ok(!served.html.includes('forge-badge'))
  assert.equal(served.warnings.length, 1)
  assert.match(served.warnings[0], /network/)
})

test('after the migration, publishing again is what opts a pre-launch site in', async () => {
  const { env, sqlite } = world()
  sqlite.exec('ALTER TABLE projects DROP COLUMN last_published_at')
  sqlite.exec(MIGRATION)
  const before = await get(env, `https://${site('p-old')}/`)
  assert.equal(before.res.status, 200)
  assert.ok(!before.html.includes('forge-badge'), 'NULL until the owner publishes again')
  await worker.markPublished(env.DB, 'p-old', 1)
  assert.ok((await get(env, `https://${site('p-old')}/`)).html.includes(BADGE), 're-publishing opts it in')
})
