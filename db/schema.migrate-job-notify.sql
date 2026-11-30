-- 任务结束邮件通知(2026-11-30)。
--
-- 生成动辄十几分钟,用户切走之后只能靠轮询/SSE 守着页面。任务落定(成功/失败/停止)时
-- 给用户发一封邮件,把人叫回来。开关存在 users 上,默认开;只对「跑得久」的任务发
-- (阈值见 src/lib/email.ts 的 JOB_DONE_MIN_SECONDS),几秒钟就结束的小改动不打扰。
-- 已存在的库跑本文件;全新库由 db/schema.sql 建同样的列。
ALTER TABLE users ADD COLUMN notify_job_done INTEGER NOT NULL DEFAULT 1;
