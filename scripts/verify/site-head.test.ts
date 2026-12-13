/**
 * 用户站点对外可见性(`node --test scripts/verify/site-head.test.ts`;docs/FORGE2.md §32)。
 *
 * No test framework: Node's own `node:test`, importing the real Worker module (`src/lib/siteHead.ts`)
 * and running the two migration SQL files against a real SQLite engine (`node:sqlite`, in memory)
 * alongside the fresh-install `db/schema.sql` — so the SQL and the tags are what gets tested, not a copy.
 *
 * Covered: share-card injection (og/twitter/canonical/noindex, description not duplicated, escaping,
 * CJK truncation, missing-<head> fallback), robots.txt / sitemap.xml bodies, the crawler UA filter,
 * and that both new migrations apply cleanly on top of the fresh schema.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { injectSiteHead, isCrawlerUa, robotsTxt, sitemapXml } from '../../src/lib/siteHead.ts'

const SCHEMA = readFileSync(new URL('../../db/schema.sql', import.meta.url), 'utf8')
const SITE_VISITS = readFileSync(new URL('../../db/schema.migrate-site-visits.sql', import.meta.url), 'utf8')
const LEAD_NOTIFY = readFileSync(new URL('../../db/schema.migrate-lead-notify.sql', import.meta.url), 'utf8')

test('injectSiteHead adds og/twitter tags, description meta and canonical when indexable', () => {
  const html = '<!doctype html><html><head><meta charset="utf-8"><title>App</title></head><body></body></html>'
  const out = injectSiteHead(html, { title: '我的简历站', description: '一句话介绍', url: 'https://demo.app.1forgen.site/' })
  assert.ok(out.includes('<meta property="og:type" content="website">'))
  assert.ok(out.includes('<meta property="og:title" content="我的简历站">'))
  assert.ok(out.includes('<meta property="og:description" content="一句话介绍">'))
  assert.ok(out.includes('<meta property="og:url" content="https://demo.app.1forgen.site/">'))
  assert.ok(out.includes('<meta name="twitter:card" content="summary">'))
  // 应用自己没写 description → 补一条
  assert.ok(out.includes('<meta name="description" content="一句话介绍">'))
  assert.ok(out.includes('<link rel="canonical" href="https://demo.app.1forgen.site/">'))
  assert.ok(!out.includes('noindex'))
  // 注入点在 <head> 开标签之后(标题还在注入块后面,页面自己的 <title> 保留)
  assert.ok(out.indexOf('og:type') < out.indexOf('<meta charset'))
  assert.ok(out.includes('<title>App</title>'))
})

test('injectSiteHead does not duplicate an existing meta description', () => {
  const html = '<html><head><meta name="description" content="app wrote this"></head><body></body></html>'
  const out = injectSiteHead(html, { title: 'T', description: 'D', url: 'https://x/' })
  assert.equal((out.match(/name="description"/g) ?? []).length, 1)
  assert.ok(out.includes('app wrote this'))
})

test('injectSiteHead marks drafts noindex, without canonical and without og:url', () => {
  const html = '<html><head></head><body></body></html>'
  const out = injectSiteHead(html, { title: 'T', description: 'D', url: '', noindex: true })
  assert.ok(out.includes('<meta name="robots" content="noindex, nofollow">'))
  assert.ok(!out.includes('canonical'))
  assert.ok(!out.includes('og:url'))
})

test('injectSiteHead escapes attribute values', () => {
  const out = injectSiteHead('<html><head></head></html>', { title: 'a"b<c>&d', url: 'https://x/' })
  assert.ok(out.includes('content="a&quot;b&lt;c&gt;&amp;d"'))
})

test('injectSiteHead truncates CJK titles and descriptions by code points', () => {
  const title = '站'.repeat(80)
  const desc = '描'.repeat(200)
  const out = injectSiteHead('<html><head></head></html>', { title, description: desc, url: 'https://x/' })
  assert.ok(out.includes(`content="${'站'.repeat(60)}…"`))
  assert.ok(out.includes(`content="${'描'.repeat(155)}…"`))
})

test('injectSiteHead survives HTML without <head>', () => {
  const out = injectSiteHead('<html><body>hi</body></html>', { title: 'T', url: 'https://x/' })
  assert.ok(out.includes('<head>') && out.includes('og:title'))
  const bare = injectSiteHead('not html', { title: 'T', url: 'https://x/' })
  assert.ok(bare.startsWith('<meta property="og:type"'))
})

test('robotsTxt allows the body but not /api/ on production, denies everything when noindex', () => {
  const allow = robotsTxt(true, 'https://demo.app.1forgen.site/sitemap.xml')
  assert.ok(allow.includes('Allow: /'))
  assert.ok(allow.includes('Disallow: /api/'))
  assert.ok(allow.includes('Sitemap: https://demo.app.1forgen.site/sitemap.xml'))
  const deny = robotsTxt(false)
  assert.ok(deny.includes('Disallow: /'))
  assert.ok(!deny.includes('Allow'))
  assert.ok(!deny.includes('Sitemap'))
})

test('sitemapXml contains exactly one escaped <loc>', () => {
  const out = sitemapXml('https://a.app.1forgen.site/')
  assert.equal((out.match(/<loc>/g) ?? []).length, 1)
  assert.ok(out.includes('<loc>https://a.app.1forgen.site/</loc>'))
  assert.equal((sitemapXml('https://x/?a=1&b=2').match(/&amp;/g) ?? []).length, 1)
})

test('isCrawlerUa keeps humans out of the visit counter, including empty UAs and preview bots', () => {
  assert.equal(isCrawlerUa('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125 Safari/537.36'), false)
  assert.equal(isCrawlerUa('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile Safari'), false)
  assert.equal(isCrawlerUa(''), true)
  assert.equal(isCrawlerUa(undefined), true)
  for (const ua of ['Googlebot/2.1', 'Twitterbot/1.0', 'facebookexternalhit/1.1', 'Slurp', 'HeadlessChrome/125', 'Lighthouse']) {
    assert.equal(isCrawlerUa(ua), true, ua)
  }
})

test('site-visits upsert works on a fresh DB; lead-notify adds the column on a pre-migration DB', () => {
  // 全新库:schema.sql 已经包含两处新结构(users.notify_leads 默认 1),不需要迁移
  const fresh = new DatabaseSync(':memory:')
  fresh.exec(SCHEMA)
  fresh.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)').run('u1', 'a@b.c', '')
  assert.equal(fresh.prepare('SELECT notify_leads FROM users WHERE id = ?').get('u1')?.notify_leads, 1)
  const upsert =
    'INSERT INTO project_visits (project_id, day, n) VALUES (?, ?, 1) ON CONFLICT(project_id, day) DO UPDATE SET n = n + 1'
  fresh.prepare(upsert).run('p1', '2026-12-14')
  fresh.prepare(upsert).run('p1', '2026-12-14')
  assert.equal(fresh.prepare('SELECT n FROM project_visits WHERE project_id = ?').get('p1')?.n, 2)

  // 存量库:users 还是老形状(没有 notify_leads)→ 迁移补列,已有用户落到默认值 1
  const legacy = new DatabaseSync(':memory:')
  legacy.exec(
    'CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, notify_job_done INTEGER NOT NULL DEFAULT 1)'
  )
  legacy.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)').run('u0', 'x@y.z', '')
  legacy.exec(LEAD_NOTIFY)
  assert.equal(legacy.prepare('SELECT notify_leads FROM users WHERE id = ?').get('u0')?.notify_leads, 1)
  // 站点访问表也能在存量库上原样建出
  legacy.exec(SITE_VISITS)
})
