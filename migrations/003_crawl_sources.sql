-- 003_crawl_sources.sql 抓取源可配置：源表 + 默认源（1 个 HN + 4 个 RSS）
-- limit_count 为每源抓取条数（默认 10）；url 为完整抓取地址（HN 源含 query 参数）

CREATE TABLE crawl_sources (
  id          BIGSERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN ('hn_algolia', 'rss')),
  url         TEXT NOT NULL,
  limit_count INT NOT NULL DEFAULT 10 CHECK (limit_count > 0),
  enabled     BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO crawl_sources (name, type, url, limit_count) VALUES
  ('Hacker News AI', 'hn_algolia',
   'https://hn.algolia.com/api/v1/search?query=AI&tags=story&hitsPerPage=30', 10),
  ('IT之家', 'rss', 'https://www.ithome.com/rss/', 10),
  ('掘金热榜', 'rss', 'https://rsshub.app/juejin/trending/all/weekly', 10),
  ('TechCrunch AI', 'rss', 'https://techcrunch.com/category/artificial-intelligence/feed/', 10),
  ('OpenAI News', 'rss', 'https://openai.com/news/rss', 10);
