-- 007_html_source.sql 新增 html 源类型与 AIHOT 精选源

ALTER TABLE crawl_sources DROP CONSTRAINT crawl_sources_type_check;
ALTER TABLE crawl_sources ADD CONSTRAINT crawl_sources_type_check
  CHECK (type IN ('hn_algolia', 'rss', 'html'));

INSERT INTO crawl_sources (name, type, url, limit_count)
SELECT 'AIHOT 精选', 'html', 'https://aihot.news/', 10
WHERE NOT EXISTS (SELECT 1 FROM crawl_sources WHERE url = 'https://aihot.news/');
