-- 用户站点访问计数(docs/FORGE2.md §32):每个项目 × 每个 UTC 天一行。
-- 发布页(live)每次入口 HTML 渲染 +1(粗略过滤爬虫 UA);草稿预览与静态资源不计入。
-- 只增不改历史行,数据面板展示最近 14 天;项目删除后行保留(无外键,清理策略与 user_events 一致)。
CREATE TABLE IF NOT EXISTS project_visits (
  project_id TEXT NOT NULL,
  day        TEXT NOT NULL,
  n          INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, day)
);
