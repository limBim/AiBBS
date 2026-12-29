-- 009_crawl_history.sql 抓取历史：每轮抓取一条记录，逐源明细存 JSONB
-- 用途：后台回看历史抓取结果与单源失败原因

CREATE TABLE IF NOT EXISTS crawl_history (
  id BIGSERIAL PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  elapsed_seconds REAL NOT NULL,
  results JSONB NOT NULL
);
