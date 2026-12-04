-- 注册来源追踪(2026-12-04)。
--
-- 这一周要在 Instagram / Threads 上发帖推广,但 users 表没有任何来源字段,注册时也不记 UTM,
-- 帖子带来多少注册、多少付费说不清。前端在首次触达时把 URL 上的 utm_* 与 document.referrer
-- 存进 localStorage(键 forge_acquisition,首次触达为准、不覆盖),注册时随请求带上,写进这几列。
--
-- 六列都允许 NULL:改造之前注册的老用户、以及既没有 utm 也不是从外站进来的用户,没有来源可记。
-- 「来源」按 signup_source 分组(后台用户列表与用户大盘),NULL 单独算一类。
-- 已存在的库跑本文件;全新库由 db/schema.sql 建同样的列。
--   本地:  npx wrangler d1 execute DB --local --file=db/schema.migrate-acquisition.sql
--   staging: npm run db:migrate:acquisition:staging
--   生产:    npm run db:migrate:acquisition:remote

ALTER TABLE users ADD COLUMN signup_source   TEXT;
ALTER TABLE users ADD COLUMN signup_medium   TEXT;
ALTER TABLE users ADD COLUMN signup_campaign TEXT;
ALTER TABLE users ADD COLUMN signup_content  TEXT;
ALTER TABLE users ADD COLUMN signup_term     TEXT;
ALTER TABLE users ADD COLUMN signup_referrer TEXT;

-- 用户大盘按 signup_source 分组统计注册 / 付费 / 收入,用户列表按来源筛选也走这列
CREATE INDEX IF NOT EXISTS idx_users_signup_source ON users(signup_source);
