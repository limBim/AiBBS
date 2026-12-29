-- 005_sources_final.sql 源清单定稿：移除 5 个不可达源，新增 3 个实测可达的国内 RSS 源
-- 删除理由：OpenAI(404)/极客公园(403) 源站拒绝；Anthropic/xAI/Gemini 境外网络阻断

DELETE FROM crawl_sources WHERE name IN (
  'OpenAI News', 'Anthropic News', 'xAI News', 'Gemini App', '极客公园'
);

INSERT INTO crawl_sources (name, type, url, limit_count)
SELECT '量子位', 'rss', 'https://www.qbitai.com/feed', 10
WHERE NOT EXISTS (SELECT 1 FROM crawl_sources WHERE url = 'https://www.qbitai.com/feed');

INSERT INTO crawl_sources (name, type, url, limit_count)
SELECT 'RadarAI', 'rss', 'https://radarai.top/feed', 10
WHERE NOT EXISTS (SELECT 1 FROM crawl_sources WHERE url = 'https://radarai.top/feed');

INSERT INTO crawl_sources (name, type, url, limit_count)
SELECT 'AI观潮精选', 'rss', 'https://aiguanchao.com/feed/featured.xml', 10
WHERE NOT EXISTS (SELECT 1 FROM crawl_sources WHERE url = 'https://aiguanchao.com/feed/featured.xml');
