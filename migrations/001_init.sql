-- 001_init.sql 增量①：三张核心表（users / contents / comments）
-- 类型与状态用 CHECK 约束收口，评论通过 parent_id/root_id 支持两层楼中楼

CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE contents (
  id            BIGSERIAL PRIMARY KEY,
  type          TEXT NOT NULL CHECK (type IN ('news', 'review', 'post')),
  title         TEXT NOT NULL,
  body          TEXT NOT NULL DEFAULT '',
  author_id     BIGINT REFERENCES users(id),
  source_url    TEXT,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'rejected')),
  reject_reason TEXT,
  publish_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 信息流按状态+发布时间倒序查询
CREATE INDEX idx_contents_status_publish_at ON contents (status, publish_at DESC);

CREATE TABLE comments (
  id         BIGSERIAL PRIMARY KEY,
  content_id BIGINT NOT NULL REFERENCES contents(id),
  parent_id  BIGINT REFERENCES comments(id),
  root_id    BIGINT REFERENCES comments(id),
  user_id    BIGINT NOT NULL REFERENCES users(id),
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_comments_content_id ON comments (content_id);
CREATE INDEX idx_comments_root_id ON comments (root_id);
