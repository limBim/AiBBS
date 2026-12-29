-- 应用级键值配置表：定时抓取间隔等运营参数（非敏感配置，管理员后台可改）
CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO app_settings (key, value) VALUES ('crawl_interval_minutes', '30')
ON CONFLICT (key) DO NOTHING;
