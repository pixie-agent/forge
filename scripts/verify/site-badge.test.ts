/**
 * "Built with Forge" link on published sites (`node --test scripts/verify/site-badge.test.ts`).
 *
 * No test framework: Node's own `node:test`, importing the real Worker modules (`src/lib/siteBadge.ts`,
 * `src/lib/publish.ts`). The eligibility query and the publish write run against a real SQLite engine
 * (`node:sqlite`, in memory) through a minimal D1 shim, seeded from the real `db/schema.sql` — so the column
 * names, the statuses and the migration file are what gets tested, not a copy of them.
 *
 * Covered: who gets the link and who does not (new free site / owner has paid / site published before the
 * feature shipped), the link target and wording, where it is inserted, the switch, and that a failing lookup
 * never breaks page serving.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { markPublished } from '../../src/lib/publish.ts'
import { injectSiteBadge, siteBadgeDue, siteBadgeEnabled, siteBadgeHtml, siteBadgeUrl } from '../../src/lib/siteBadge.ts'

const SCHEMA = readFileSync(new URL('../../db/schema.sql', import.meta.url), 'utf8')
const MIGRATION = readFileSync(new URL('../../db/schema.migrate-site-badge.sql', import.meta.url), 'utf8')

/** The slice of D1 the two modules use: prepare().bind().first() / .run() */
function d1(sqlite: DatabaseSync): D1Database {
  const wrap = (sql: string, args: unknown[]) => ({
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ success: true, results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } }),
  })
  return {
    prepare: (sql: string) => ({ ...wrap(sql, []), bind: (...args: unknown[]) => wrap(sql, args) }),
  } as unknown as D1Database
}

/** A fresh database built from the real schema, with one user and one unpublished project */
function fixture() {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(SCHEMA)
  const db = d1(sqlite)
  const userId = 'user-free'
  const projectId = 'project-1'
  sqlite.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, 'free@example.com', 'x')").run(userId)
  sqlite.prepare("INSERT INTO projects (id, user_id, slug, name) VALUES (?, ?, 'badge-test', 'Badge test')").run(projectId, userId)
  const col = (sql: string) => sqlite.prepare(sql).get() as Record<string, unknown>
  return { sqlite, db, userId, projectId, col }
}

test('a site published by the new code, owner never paid → the live pages carry the link', async () => {
  const { db, projectId, col } = fixture()
  assert.equal(await siteBadgeDue(db, projectId), false, 'an unpublished project has not published since launch yet')

  await markPublished(db, projectId, 1)

  assert.equal(await siteBadgeDue(db, projectId), true)
  assert.ok(col('SELECT last_published_at AS t FROM projects').t, 'publishing stamps last_published_at')
})

test('owner has paid → no link, on every page view until they are no longer a paying customer', async () => {
  const { sqlite, db, userId, projectId } = fixture()
  await markPublished(db, projectId, 1)
  assert.equal(await siteBadgeDue(db, projectId), true)

  // A pending order is not a payment
  sqlite
    .prepare("INSERT INTO orders (id, user_id, provider, provider_ref, amount_minor, credits, status) VALUES ('o1', ?, 'creem', 'ref-1', 900, 20, 'pending')")
    .run(userId)
  assert.equal(await siteBadgeDue(db, projectId), true, 'a pending order does not count as paid')

  // One paid order (a credit pack, or a subscription charge — both land here as status = 'paid')
  sqlite.prepare("UPDATE orders SET status = 'paid' WHERE id = 'o1'").run()
  assert.equal(await siteBadgeDue(db, projectId), false, 'a paid order removes the link without a re-publish')

  // A refunded order is no longer a payment by the rule's own definition (no row with status = 'paid')
  sqlite.prepare("UPDATE orders SET status = 'refunded' WHERE id = 'o1'").run()
  assert.equal(await siteBadgeDue(db, projectId), true)

  // An active subscription (including a plan granted from the admin console: provider = 'manual')
  sqlite.prepare("INSERT INTO subscriptions (id, user_id, provider, catalog_id, status) VALUES ('sub-1', ?, 'creem', 'plan_plus', 'active')").run(userId)
  assert.equal(await siteBadgeDue(db, projectId), false)

  // Every other subscription state means "no active plan"
  for (const status of ['canceled', 'past_due', 'unpaid', 'expired', 'paused']) {
    sqlite.prepare('UPDATE subscriptions SET status = ? WHERE id = ?').run(status, 'sub-1')
    assert.equal(await siteBadgeDue(db, projectId), true, `subscription.${status} must not count as active`)
  }
})

test('a site published before the feature shipped stays as it was; re-publishing it opts it in', async () => {
  const { sqlite, db, projectId, col } = fixture()

  // What an existing project looks like after the migration: published long ago, last_published_at never set
  sqlite
    .prepare("UPDATE projects SET status = 'published', published_version = 1, published_at = '2026-10-01 08:00:00' WHERE id = ?")
    .run(projectId)
  assert.equal(await siteBadgeDue(db, projectId), false, 'pre-launch site of a never-paid owner: no link')

  await markPublished(db, projectId, 2)
  assert.equal(await siteBadgeDue(db, projectId), true, 'pressing Publish again is a publish after launch')
  const times = col('SELECT published_at, last_published_at FROM projects')
  assert.equal(times.published_at, '2026-10-01 08:00:00', 'a re-publish must not move the first-publish time the dashboard relies on')
  assert.notEqual(times.last_published_at, null)

  // The link is evaluated on the project, not on the account: a second site of the same owner that was never
  // re-published keeps its original pages
  sqlite.prepare("INSERT INTO projects (id, user_id, slug, name, status, published_version, published_at) VALUES ('project-old', ?, 'old-site', 'Old', 'published', 1, '2026-10-01 08:00:00')").run('user-free')
  assert.equal(await siteBadgeDue(db, 'project-old'), false)
  assert.equal(await siteBadgeDue(db, projectId), true)
})

test('the switch is one config value: unset or on = on, off (and its synonyms) = off', () => {
  assert.equal(siteBadgeEnabled({}), true)
  assert.equal(siteBadgeEnabled({ SITE_BADGE: '' }), true)
  assert.equal(siteBadgeEnabled({ SITE_BADGE: 'on' }), true)
  for (const off of ['off', 'OFF', ' 0 ', 'false', 'no']) assert.equal(siteBadgeEnabled({ SITE_BADGE: off }), false, off)
})

test('link target: the platform home page with the UTM the signup tracking already reads', () => {
  assert.equal(
    siteBadgeUrl('https://app.1forgen.site'),
    'https://app.1forgen.site/?utm_source=site-badge&utm_medium=referral&utm_campaign=built-with'
  )
  // The UTM names are exactly what web/src/lib/acquisition.ts stores and src/lib/acquisition.ts writes to users
  const params = new URL(siteBadgeUrl('https://app.1forgen.site')).searchParams
  assert.deepEqual([...params.keys()], ['utm_source', 'utm_medium', 'utm_campaign'])
  assert.equal(params.get('utm_source'), 'site-badge')
})

test('markup: opens in a new tab, no opener, no referrer, and cannot break out of the script element', () => {
  const html = siteBadgeHtml('Built with Forge', siteBadgeUrl('https://app.1forgen.site'))
  assert.match(html, /<a href="https:\/\/app\.1forgen\.site\/\?utm_source=site-badge&amp;utm_medium=referral&amp;utm_campaign=built-with" target="_blank" rel="noopener noreferrer" style="/)
  assert.match(html, /<forge-badge id="forge-badge" style="[^"]*position:fixed!important/)
  assert.equal((html.match(/<\/script/gi) ?? []).length, 1, 'only the closing tag of its own script')
  assert.ok(!html.includes('<!--'), 'an HTML comment opener inside a script element changes how it is parsed')
  // The static part works without the script: the link sits inside the fixed host, before the script
  assert.ok(html.indexOf('<forge-badge') < html.indexOf('<a ') && html.indexOf('</forge-badge>') < html.indexOf('<script>'))
})

test('wording follows the page language: Chinese for lang="zh…", English for everything else', () => {
  const url = siteBadgeUrl('https://app.1forgen.site')
  const text = (html: string) => />([^<>]+)<\/a>/.exec(injectSiteBadge(html, url))?.[1]
  assert.equal(text('<!doctype html><html lang="zh-CN"><head></head><body></body></html>'), '由 Forge 生成')
  assert.equal(text('<html lang="zh"><body></body>'), '由 Forge 生成')
  assert.equal(text("<html LANG='zh-Hant'><body></body>"), '由 Forge 生成')
  for (const lang of ['en', 'en-US', 'ja', 'ko', 'de', 'zu', 'nl']) {
    assert.equal(text(`<html lang="${lang}"><body></body>`), 'Built with Forge', lang)
  }
  assert.equal(text('<html><body></body>'), 'Built with Forge', 'no lang attribute at all')
})

test('injected in front of </body>, or appended when there is none; the page itself is left untouched', () => {
  const url = siteBadgeUrl('https://app.1forgen.site')
  const page = '<!doctype html>\n<html lang="en">\n<head><title>x</title></head>\n<body>\n<div id="root"></div>\n</body>\n</html>\n'
  const out = injectSiteBadge(page, url)
  const start = out.indexOf('<forge-badge')
  const body = out.indexOf('</body>')
  assert.ok(start > out.indexOf('<div id="root"></div>'), 'after the page content')
  assert.ok(start < body && out.lastIndexOf('<script>') < body, 'the badge and its script sit in front of </body>')
  assert.equal(out.slice(0, start) + '</body>\n</html>\n', page, 'everything before the badge is byte-identical')

  const fragment = '<html lang="en"><body><p>hi</p>'
  const out2 = injectSiteBadge(fragment, url)
  assert.ok(out2.startsWith(fragment), 'no </body>: the badge is appended at the end')
})

test('a failing lookup never breaks page serving: no column yet (migration not run), or the database is down', async () => {
  const quiet = console.warn
  const warnings: string[] = []
  console.warn = (msg: string) => warnings.push(msg)
  try {
    // Existing database, new code deployed before the migration
    const { sqlite, db, projectId } = fixture()
    sqlite.exec('ALTER TABLE projects DROP COLUMN last_published_at')
    assert.equal(await siteBadgeDue(db, projectId), false)
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /no such column/i)

    // Unknown project (on a database that does have the column: nothing to warn about, just not eligible)
    assert.equal(await siteBadgeDue(fixture().db, 'missing'), false)
    assert.equal(warnings.length, 1, 'an unknown project is simply not eligible, not an error worth a warning')

    // Database throws
    const broken = {
      prepare: () => {
        throw new Error('D1_ERROR: network')
      },
    } as unknown as D1Database
    assert.equal(await siteBadgeDue(broken, projectId), false)
    assert.equal(warnings.length, 2)
    assert.match(warnings[1], /network/)
  } finally {
    console.warn = quiet
  }
})

test('migration and fresh schema agree: an existing database gets the same column db/schema.sql creates', async () => {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(SCHEMA)
  // Pretend this database predates the feature
  sqlite.exec('ALTER TABLE projects DROP COLUMN last_published_at')
  assert.throws(() => sqlite.prepare('SELECT last_published_at FROM projects').get())

  sqlite.exec(MIGRATION)

  const fresh = new DatabaseSync(':memory:')
  fresh.exec(SCHEMA)
  const columns = (s: DatabaseSync) => s.prepare("SELECT name, type, \"notnull\", dflt_value FROM pragma_table_info('projects') WHERE name = 'last_published_at'").all()
  assert.deepEqual(columns(sqlite), columns(fresh))

  const db = d1(sqlite)
  sqlite.prepare("INSERT INTO users (id, email, password_hash) VALUES ('u', 'u@example.com', 'x')").run()
  sqlite.prepare("INSERT INTO projects (id, user_id, slug, status, published_version, published_at) VALUES ('p', 'u', 'legacy', 'published', 3, '2026-09-01 00:00:00')").run()
  assert.equal(await siteBadgeDue(db, 'p'), false, 'legacy row: NULL until the owner publishes again')
  await markPublished(db, 'p', 4)
  assert.equal(await siteBadgeDue(db, 'p'), true)
})
