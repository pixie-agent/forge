-- "Built with Forge" link on published sites (2026-12-12; docs/FORGE2.md §31).
--
-- projects.last_published_at is the time (UTC) of the most recent publish; every publish overwrites it.
-- Whether a live page carries the link is decided when the HTML is served, from this column:
--   not NULL = the project was published (or re-published) after the feature shipped -> may carry it;
--   NULL     = published before the feature shipped and never re-published -> the page stays exactly as it was,
--              so existing sites do not suddenly grow a link they never had.
--
-- published_at (first publish, used by the dashboard for daily publish counts) is not affected: a re-publish
-- only moves last_published_at.
-- Run this file on an existing database; fresh databases get the same column from db/schema.sql.
-- **Migrate first, then deploy the Worker**: the new publish endpoint writes this column and fails with
-- "no such column" on an unmigrated database (serving pages is not affected: a failed lookup just omits the link).
--   local:    npx wrangler d1 execute DB --local --file=db/schema.migrate-site-badge.sql
--   staging:  npm run db:migrate:site-badge:staging
--   production: npm run db:migrate:site-badge:remote

ALTER TABLE projects ADD COLUMN last_published_at TEXT;
