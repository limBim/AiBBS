-- 008_backup_source.sql 主备源策略：AIHOT 精选作为 AI观潮精选的备份源
-- 主源本轮抓取成功时备份源跳过，避免同一聚合站双通道重复抓取

ALTER TABLE crawl_sources
  ADD COLUMN IF NOT EXISTS backup_of_id INT REFERENCES crawl_sources(id);

UPDATE crawl_sources
   SET backup_of_id = (SELECT id FROM crawl_sources WHERE name = 'AI观潮精选')
 WHERE name = 'AIHOT 精选'
   AND backup_of_id IS NULL;
