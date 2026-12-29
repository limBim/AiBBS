-- 增量：内容点赞/点踩（迁移 013）
-- 单表 + 唯一索引实现一人一票状态机（1=点赞，-1=点踩；无记录=未投票），计数走 COUNT 聚合，
-- 不在 contents 表加 like_count/dislike_count 字段（宪法约束）
CREATE TABLE user_content_interactions (
  id               BIGSERIAL PRIMARY KEY,
  user_id          BIGINT NOT NULL REFERENCES users(id),
  content_id       BIGINT NOT NULL REFERENCES contents(id),
  interaction_type SMALLINT NOT NULL CHECK (interaction_type IN (1, -1)),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, content_id)
);

-- 计数聚合按 content_id 查，加索引避免全表扫描
CREATE INDEX idx_interactions_content_id ON user_content_interactions (content_id);
