-- 留资邮件通知的开关(docs/FORGE2.md §32):生成的网站收到新留资(db.add 写入线上数据)时,
-- 给项目主人发邮件;这个列决定要不要发。默认开(1),与 notify_job_done 同一套偏好模式。
-- 列还没加上时,读方按 COALESCE(notify_leads, 1) / 默认开启兜底,不阻塞部署。
ALTER TABLE users ADD COLUMN notify_leads INTEGER NOT NULL DEFAULT 1;
