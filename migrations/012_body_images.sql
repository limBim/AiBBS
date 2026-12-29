-- 正文图片列表：详情补抓时按出现顺序从原文正文提取，元素为 {url, para}，
-- para 为图片前方正文段数（前端按序号原位插图依据）；与封面 cover_url 分开存储，无图为 NULL
ALTER TABLE contents ADD COLUMN body_images JSONB;
