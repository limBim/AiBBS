-- 004_sources_adjust.sql 源清单调整：移除 TechCrunch AI（403 反爬），新增 4 个 RSS 源
-- 幂等：按 url 判重，避免重复插入

DELETE FROM crawl_sources WHERE name = 'TechCrunch AI';

INSERT INTO crawl_sources (name, type, url, limit_count)
SELECT 'Anthropic News', 'rss',
       'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_news.xml', 10
WHERE NOT EXISTS (
  SELECT 1 FROM crawl_sources WHERE url = 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_news.xml'
);

INSERT INTO crawl_sources (name, type, url, limit_count)
SELECT 'xAI News', 'rss',
       'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_xainews.xml', 10
WHERE NOT EXISTS (
  SELECT 1 FROM crawl_sources WHERE url = 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_xainews.xml'
);

INSERT INTO crawl_sources (name, type, url, limit_count)
SELECT 'Gemini App', 'rss',
       'https://blog.google/innovation-and-ai/products/gemini-app/rss/', 10
WHERE NOT EXISTS (
  SELECT 1 FROM crawl_sources WHERE url = 'https://blog.google/innovation-and-ai/products/gemini-app/rss/'
);

INSERT INTO crawl_sources (name, type, url, limit_count)
SELECT '极客公园', 'rss', 'https://www.geekpark.net/rss', 10
WHERE NOT EXISTS (
  SELECT 1 FROM crawl_sources WHERE url = 'https://www.geekpark.net/rss'
);
