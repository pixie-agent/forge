# Marketing scenario — research and proposed design (2026-12-03)

> Status: **research / proposal, nothing implemented.** Nothing in this document is a decision yet.
> Companion docs: `docs/FORGE2.md` §13 (artifact form), §17 (generation quality), §25 (project subdomains).

## 1. Where we are today

Forge has exactly one generation path. Every request — app, portfolio, shop front — goes through the
same **planner → coder → build → reviewer → rebuild** DAG with the same two prompts, and comes out as
the same thing: a **client-rendered Vite + React SPA**.

| Fact | Where | Consequence for marketing |
| --- | --- | --- |
| One pipeline, `forge-default` | `agent/orchestration/pipeline.default.json` | No place to branch by scenario |
| One planner persona ("product manager / requirements analyst") | `prompts/system/planner.md` | Optimizes for features, not for conversion |
| One coder contract: sticky nav → Hero → **2–4 "real function" sections → `<StatGrid>` with real data** | `prompts/system/coder.md` | A marketing page has nothing to put in `<StatGrid>`; the contract forces CRUD into it |
| Coder must not touch `index.html`, `vite.config.js`, `public/`-equivalent | `runner.ts` `PLATFORM_FILES`, restored before every build | SEO tags, `robots.txt`, `sitemap.xml` can't be produced by the model |
| Entry HTML is served with `CSP: sandbox allow-scripts …` (no `allow-same-origin` → opaque origin) | `src/routes/serve.ts` `SANDBOX_CSP` | Needed for the multi-tenant subdomain isolation; see §2 |
| Only `<title>` is injected at delivery, from `projects.name` | `src/lib/artifacts.ts` `injectRuntime` | No description / OG / canonical |
| `jobs.type` is `'generate' \| 'chat'`; `projects` has no scenario column | `db/schema.sql` | No persistence for "this project is a marketing site" |

Landing examples already lean marketing (`landing.example3` = "SaaS product landing page", plus café /
portfolio / bakery / wedding), but they are generated with the app-oriented contract.

## 2. Measured: what a crawler sees on a published site today

Probed on 2026-12-03 against production `<slug>.app.1forgen.site` (three featured projects):

```
HTTP/2 200
content-security-policy: sandbox allow-scripts allow-forms allow-popups allow-modals allow-popups-to-escape-sandbox
cache-control: no-store
content-type: text/html; charset=utf-8

<head>
<script>window.__FORGE_API_BASE__="/api";window.__FORGE_ENV__="live"</script>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>拾雾茶事</title>
    <script type="module" crossorigin src="./assets/index-dhZEYKW_.js"></script>
    <link rel="stylesheet" crossorigin href="./assets/index-HgfBeNAh.css">
</head>
```

| Probe | Result |
| --- | --- |
| Raw entry HTML size | **469 – 638 bytes**; `<body>` contains 5 non-script tags (the empty `#root` div) |
| `<meta name="description">` | Present on 1 of 3 sites (written at runtime by the model, by luck it landed in `<head>`) |
| `og:*` / `twitter:*` tags | **None** on all three |
| `robots.txt` on the project host | **200 + `text/html`** — the SPA fallback serves the entry page |
| `sitemap.xml` on the project host | **200 + `text/html`** — same |
| Googlebot UA | Identical response (no special handling) |
| Headless Chrome (real render) | 29.5 KB of DOM, h1 present, page fully works → the page is fine **in a browser**; only non-JS fetchers see nothing |

Google's own guidance (`developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics`):
"All pages with a 200 HTTP status code are sent to the rendering queue … server-side or pre-rendering is
still a great idea because it makes your website faster for users and crawlers, and **not all bots can run
JavaScript**." That is the whole gap: social crawlers (Facebook, LinkedIn, X, Slack, WeChat, iMessage) and
most AI-answer crawlers do not run JS, and Google indexes JS pages with a delay and a capped render budget.

## 3. What a "marketing scenario" has to produce

Pulled from how the category is positioned (Durable: SEO assistant with auto meta titles/descriptions;
Lovable: project-level SEO settings + social preview image, per-page tags only via prompting
`react-helmet-async`; v0: good SEO but technical). None of them documents automatic Open Graph generation —
it is a gap across the category, which makes it a credible differentiator for Forge.

| # | Capability | Why it matters | Who needs it (raw HTML / JS ok) |
| --- | --- | --- | --- |
| M1 | **Share card**: `og:title`, `og:description`, `og:image` (1200×630, absolute URL), `og:url`, `og:type=website`, `twitter:card=summary_large_image` | The link preview **is** the ad in chat/IM. Without it the link renders as a bare URL | **Raw HTML** |
| M2 | **Search basics**: `<title>` ≤ 60 chars, `<meta description>` ≤ 155, `canonical`, `lang`, `robots` | Indexing + click-through | Raw HTML (Google tolerates JS with delay) |
| M3 | **Crawlable content**: hero copy, headings, body text in the HTML | Social crawlers read `og:description`; AI crawlers read the body | **Raw HTML** for AI crawlers; JS ok for Google |
| M3b | **`/robots.txt` and `/sitemap.xml`** as real files (currently 200-HTML SPA fallback) | Sitemap discovery; `Sitemap:` directive | n/a |
| M4 | **Conversion wiring**: one primary CTA, lead form → `db` collection, optional UTM capture, optional GA4 | Turns a page into a campaign asset | JS ok (uses existing SDK) |
| M5 | **Conversion-oriented copy**: value proposition, social proof, offer, urgency, FAQ, single CTA | What makes it "marketing" rather than "an app with a hero" | n/a (prompt) |
| M6 | **Per-route meta** for multi-page sites (campaign page per product/city) | Each URL gets its own card | Raw HTML per route |
| M7 | **Analytics / A/B / pixel** | Later. GA4 connector exists; UTM logging is cheap | JS ok |

**Hard constraint that shapes everything:** M1 / M2 / M3 / M6 need content in the **served HTML**, and the
served HTML is produced by a platform file the model may not edit. So the scenario cannot be done by
prompts alone — it needs a delivery-side change (§4 "Delivery side").

**OG image:** there is no screenshot/render service in the stack. Recommended: let the user upload one
(→ `blob`, the existing object store), otherwise compose a deterministic SVG → PNG from brand color +
title + tagline (or a gradient + text). Do **not** block the scenario on automatic screenshots.

## 4. Scenario selection — where the branch lives

Three options were compared. Recommendation: **B**.

| | A. Auto-detect in the planner | B. User picks a scenario ("App" / "Marketing") | C. Both, with override |
| --- | --- | --- | --- |
| UX | Zero UI, but the user can't correct a wrong guess | Explicit, one tap on the landing box | One tap + override |
| Cost when wrong | A landing page gets CRUD sections it never wanted; a shop gets no SEO | None | None |
| Data | None | `projects.scenario` + `jobs.payload.scenario` | Same as B |
| Fits billing / analytics | Hidden | Visible in dashboard funnel | Visible |

Why not A alone: the coder contract is **strong** (2–4 real-function sections, `<StatGrid>` with real
numbers). A marketing brief that happens to read like an app brief will get an app. Only an explicit
choice reliably removes those sections from the contract.

Why B over C: C's detection is only used to pre-select the chip, and a wrong pre-selection is still a
one-tap fix — so C ≈ B with extra moving parts. Ship B first; add detection later if the data shows
users picking wrong.

### Proposed data model (incremental migrations)

- `projects.scenario TEXT NOT NULL DEFAULT 'web'` (`db/schema.migrate-scenario.sql`); values `web | marketing`.
- `jobs.type` gains `marketing` **or** `jobs.payload.scenario` carries it. Prefer the latter: `type` drives
  credit cost (`jobCost(type)`) and the admin dashboards group by it; a marketing generation costs the
  same as a `generate` and should not fragment those dashboards.
- `RunRequest.scenario?: 'web' | 'marketing'` (Worker `src/lib/agent.ts` + agent `agent/src/types.ts`, the
  two copies must stay in sync) → available to `{{ scenario }}` in prompts and to `if:` conditions.
- Admin pipeline: a step gains `scenario: ["marketing"]` filter, mirroring how `defaultPipeline()` already
  drops `planner` for chat and `reviewer` when the polish budget is short.

### Prompt architecture (one tree, two contracts)

Keep one pipeline file; make the planner and coder contracts scenario-aware via shared fragments:

```
prompts/shared/scenario-block.web.md          ← today's "page structure" + "interaction coverage" (moved verbatim)
prompts/shared/scenario-block.marketing.md    ← new: conversion copy + lead capture + no CRUD for CRUD's sake
prompts/shared/seo-contract.md                ← new: how to write title/description/OG (the model fills a
                                                 src/site.js manifest, the platform turns it into tags)
```

`coder.md` keeps its file-permission and language blocks and includes `{{ scenarioBlock }}`; the
reviewer gets a marketing checklist (CTA above the fold, one primary action per screen, form → db
wired, copy specificity) in place of the CRUD self-check.

### Delivery side (the part prompts can't reach)

Today `injectRuntime()` only replaces `<title>`. Proposed, for `scenario = marketing` projects only:

1. **Head injection at delivery** (same mechanism as `<title>` today): read a per-project **site
   manifest** (title, description, OG image key, canonical) and inject `<meta>` / `<link>` tags into the
   served HTML. Cheap, deterministic, no build change.
2. **`robots.txt` / `sitemap.xml`**: `serve.ts` answers these two paths from the manifest instead of the
   SPA fallback (for all published projects, not only marketing — the 200-HTML answer is a bug for any
   site that cares about SEO).
3. **Pre-rendering the body** (M3): render the SPA at build time in the agent container (headless
   Chromium is **not** in the current image; adding it costs image size and build time) or accept
   "crawlers see head tags only" for v1. Recommend **deferring**: head injection covers the share card
   and the snippet; body pre-rendering is a phase-2 decision with real cost.
4. **OG image**: user upload → `blob` (2 MB cap today, fine for a 1200×630 JPEG/WebP); fallback = a
   deterministic branded SVG/PNG rendered by the Worker from the manifest.

The `CSP: sandbox` header itself does not need to change for v1: everything in this list is either
server-side injection or static content, and a real browser render of the published page works
(verified with headless Chrome: 29.5 KB DOM, h1 present).

## 5. The sandbox header and SEO

Measured facts first:

- The published page **renders correctly in a real browser** under the sandbox (headless Chrome above).
- Google documents that it renders JS, with a queue, and recommends pre-rendering because "not all bots
  can run JavaScript".
- **Open question (could not verify from this environment):** whether Google's Web Rendering Service
  executes scripts under a response `Content-Security-Policy: sandbox` without `allow-same-origin`.
  Public discussion exists but I could not confirm a definitive answer — search tooling returned empty
  on the exact queries and `developers.google.com` was unreachable for WebFetch (curl worked for the
  basics page; the `fix-search-javascript` URL 404'd, likely moved). This is worth one hour of
  empirical testing: publish a staging site, submit it in Search Console, watch "Crawled – currently
  not indexed" / rendered HTML in URL Inspection. This decision is **the user's call to schedule**, not
  something to assume either way.


## 6. Recommended phasing

| Phase | Scope | Main files |
| --- | --- | --- |
| **P0** — what makes "marketing" real | Scenario chip on landing + workspace; `projects.scenario`; `RunRequest.scenario`; marketing contracts for planner / coder / reviewer; head injection + `robots.txt` / `sitemap.xml` from a per-project site manifest; OG image upload → `blob` | `web/` (landing, workspace, 11 dictionaries), `src/routes/generate.ts`, `src/lib/agent.ts`, `src/routes/serve.ts`, `src/lib/artifacts.ts`, `agent/src/{pipeline,runner,types}.ts`, `prompts/**`, `db/schema.migrate-scenario.sql`, `docs/FORGE2.md` (new section) |
| P1 | Body pre-rendering at build time (needs headless Chromium in the agent image); per-route meta for campaign pages | `agent/template/vite.config.js`, `agent/Dockerfile`, `serve.ts` |
| P1 | CTA click / lead conversion counters | template `src/lib/forge.js`, `prompts/shared/data-sdk.md` |
| P2 | Auto-detect scenario to pre-select the chip; A/B headline variants; ad-pixel connectors | — |

P0 is deliberately prompt + delivery-side only: no new runtime dependency, no change to the sandbox
header, and the web scenario is byte-for-byte untouched when `scenario = 'web'`.

## 7. Risks and open items

| Risk | Mitigation / status |
| --- | --- |
| `og:image` fetcher must receive **image bytes**, not the SPA fallback | Blob GET (`src/lib/appdata.ts` `handleBlob`) returns the object with its stored `Content-Type` and CORS headers, but **no `Cache-Control`** — social crawlers will re-fetch on every share. Add `Cache-Control: public, max-age=…` for blob GETs, and verify the URL shape `https://<slug>.<platform>/api/blob/<key>` returns `image/*` on staging. |
| OG image source | No screenshot/render service exists in the stack. v1: user upload (2 MB blob cap is fine for a 1200×630 JPEG/WebP) with a deterministic branded SVG/PNG fallback rendered from the manifest. |
| Model writes stock copy ("revolutionize your workflow") | Marketing contract bans stock phrases and requires concrete numbers / names / offers; reviewer checklist item. |
| A marketing brief still gets CRUD sections | Only an explicit scenario choice removes the 2–4 "real function" rule from the contract (§4); do not rely on auto-detection for this. |
| Per-route meta on a hash-routed SPA | Hash fragments are not sent to the server, so `/x` and `/y` share one HTML. Real per-route meta needs path routing + pre-rendered HTML per route (P1). |
| Existing sites with wrong `robots.txt` (200 + HTML) | The `serve.ts` fix is scenario-independent and should ship for **all** published projects. |
| Search Console verification meta tag | Store the verification token in the site manifest and inject it — same mechanism as OG tags. |
| `projects.scenario` default | `DEFAULT 'web'` keeps every existing project on the current contract. |

## 8. Open question worth one hour of empirical testing

Whether Google's rendering service executes scripts under a response header
`Content-Security-Policy: sandbox allow-scripts …` **without** `allow-same-origin` could not be
confirmed from this environment (search tooling returned empty on the exact queries; the relevant
Google docs page moved). Cheap test: publish a staging site, add it to Search Console, and read the
rendered HTML in URL Inspection. This does not block P0 (head injection is server-side), but it
decides whether P1 body pre-rendering is "nice to have" or "required".
