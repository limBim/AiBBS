-- 006_aiguanchao_daily.sql 补充 AI观潮日报源（实测可达，作为精选的补充备选）

INSERT INTO crawl_sources (name, type, url, limit_count)
SELECT 'AI观潮日报', 'rss', 'https://aiguanchao.com/feed/daily.xml', 10
WHERE NOT EXISTS (
  SELECT 1 FROM crawl_sources WHERE url = 'https://aiguanchao.com/feed/daily.xml'
);
