/**
 * Publishing a project: the one place that writes the "this version is live" fields of `projects`.
 * Used by `POST /api/projects/:id/publish`; kept out of the route so the write can be exercised in Node
 * (`scripts/verify/site-badge.test.ts`).
 *
 * Two timestamps, with different meanings:
 *   - `published_at` is the **first** time the project ever went live (COALESCE keeps it). The dashboard counts
 *     daily publishes and publish-to-first-version time from it, so it must not move on a re-publish.
 *   - `last_published_at` is the **latest** publish. It decides whether the live pages carry the "Built with Forge"
 *     link (src/lib/siteBadge.ts): NULL = published before that feature shipped and never re-published.
 */

export async function markPublished(db: D1Database, projectId: string, version: number): Promise<void> {
  await db
    .prepare(
      `UPDATE projects
          SET status = 'published', published_version = ?,
              published_at = COALESCE(published_at, datetime('now')),
              last_published_at = datetime('now'),
              updated_at = datetime('now')
        WHERE id = ?`
    )
    .bind(version, projectId)
    .run()
}
