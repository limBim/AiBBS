-- 内容封面图：抓取补抓阶段从原文页 og:image 提取，用户帖无封面（NULL）
ALTER TABLE contents ADD COLUMN cover_url TEXT;
