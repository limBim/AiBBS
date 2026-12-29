-- 002_offline.sql 文章维护：新增 offline（下架）状态，可从下架恢复为已发布

ALTER TABLE contents DROP CONSTRAINT contents_status_check;
ALTER TABLE contents ADD CONSTRAINT contents_status_check
  CHECK (status IN ('pending', 'published', 'rejected', 'offline'));
