# Changelog

This file records user-visible platform, deployment, security, and licensing changes. The first tagged release is `v0.1.0`; later changes are listed under `Unreleased` until they are tagged.

## Unreleased

### Added

- "Built with Forge" link on the published sites of free accounts. The Worker appends a small link back to the platform (`由 Forge 生成` on Chinese-language pages) to the live pages of every project published from now on whose owner has never paid. It opens in a new tab with `utm_source=site-badge`, so signups through it are counted in the admin dashboard. Sites of paying users carry nothing; sites published before this change keep their pages as they are until they are published again. One config line switches it off (`SITE_BADGE`). Requires the new migration `db/schema.migrate-site-badge.sql`, run before deploying. The pricing section and the scenario-page FAQs state the rule.
- IndexNow support for faster discovery by Bing and Yandex: the Worker serves the key file at `GET /<key>.txt` and, when `sitemap.xml` is requested on the production host, submits the sitemap URLs to `api.indexnow.org` (at most once per Worker instance per 6 hours; staging never submits). The key comes from the new `INDEXNOW_KEY` variable.

### Changed

- The repository overview now opens with what Forge does for users, with screenshots of live sites; the technical documentation follows below.
- Fixed the production Cloudflare Web Analytics token: the previous value sent the data to a different Web Analytics site, so visits of the platform homepage were not recorded under the site for `app.1forgen.site`. Production now uses that site's token.

## v0.1.0

First tagged release of the platform source. Everything below this heading was previously listed under `Unreleased`.

### Added

- PolyForm Noncommercial 1.0.0 platform licensing and a separate commercial-licensing path.
- Added the generated template lockfile and complete runtime dependency notices to source exports and published artifacts.
- Public contribution, security, support, conduct, issue, pull-request, ownership, CI, and dependency-update configuration.
- Reproducible local bootstrap with Node.js 22.19+, all-package validation, and self-hosting documentation.
- A generic `wrangler.example.jsonc` for independent deployments.

### Changed

- Migrated the Agent SDK from the deprecated `@mariozechner` package scope to `@earendil-works/pi-coding-agent`.
- Added production guards to both Cloud Run production deployment commands.
- Switched Agent container dependency installation to `npm ci` and the final process to a non-root user.
- Removed 1forgen email identity fallbacks; sending now requires explicit runtime configuration.
- Fixed local Agent startup to compile TypeScript before running `dist/index.js`; direct strip-types execution could not resolve the source `.js` import specifiers.
- Fixed local free-channel dispatch so `.dev.vars.example` explicitly overrides the maintainer production `AGENT_URL_FREE` with `http://localhost:8080`.
- Added an explicit `pending → running` handshake, immediate settlement for definitive Agent response errors, and request/SSE-driven stale-job settlement so users cannot wait indefinitely when cron is absent.

### Security

- Updated compatible dependency versions until all four npm projects report zero known vulnerabilities through `npm audit`.
