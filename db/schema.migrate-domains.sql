-- Custom domains for user projects (2026-11-29), Cloudflare for SaaS.
-- Run this file on an existing database; brand-new databases get the same table from db/schema.sql (see AGENTS.md §3).
--   staging:    npm run db:migrate:domains:staging
--   production: npm run db:migrate:domains:remote
--
-- One row per custom hostname attached to a project. The hostname itself is the lookup key: the Worker
-- resolves an incoming Host header against this table (see src/lib/domains.ts), so hostname must be UNIQUE
-- across all projects and users. Cloudflare's custom-hostname object is mirrored in cf_* columns; status /
-- ssl_status are refreshed from the API, never trusted from the client. The (project_id, hostname) pair is
-- not enough for uniqueness because two projects must never answer on the same hostname.
--
-- Why hostname uniqueness is global: Cloudflare for SaaS also enforces it zone-wide, so a duplicate would fail
-- at the API anyway; the UNIQUE index here is the race backstop and the primary lookup path.

CREATE TABLE IF NOT EXISTS project_domains (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  hostname TEXT NOT NULL,
  cf_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',          -- pending | active | moved | deleted (Cloudflare status)
  ssl_status TEXT NOT NULL DEFAULT 'pending',       -- pending | active | initializing | validation_running ...
  verification_json TEXT NOT NULL DEFAULT '{}',     -- ownership_verification + ssl.validation_records as returned by CF
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_project_domains_hostname ON project_domains(hostname);
CREATE INDEX IF NOT EXISTS idx_project_domains_project ON project_domains(project_id);

-- Rows are deleted together with the project (no FK on purpose: the rest of the schema avoids FKs for D1
-- import/export simplicity; project deletion explicitly removes domain rows in src/routes/projects.ts).
