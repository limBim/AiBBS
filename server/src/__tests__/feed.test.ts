import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Pool } from 'pg';
import { buildApp } from '../app';
import { applyMigrations, getTestPool, truncateAll } from './helpers';

describe('信息流 GET /api/contents', () => {
  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await truncateAll();
  });

  afterAll(async () => {
    await (getTestPool() as Pool).end();
  });

  it('只返回 published 的内容，pending 的用户帖不出现在信息流', async () => {
    const db = getTestPool();
    await db.query(`
      INSERT INTO contents (type, title, body, status, publish_at) VALUES
        ('news',  '已发布的新闻', '正文', 'published', now() - interval '2 hours'),
        ('post',  '待审的用户帖', '正文', 'pending',   now() - interval '1 hour')
    `);

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents' });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    expect(body.data.items.map((i: { title: string }) => i.title)).toEqual(['已发布的新闻']);
  });

  it('每条内容返回 like_count 与 comment_count：赞数按互动表统计，评论数只算一级（不含楼中楼回复）', async () => {
    const db = getTestPool();
    // 两个投票用户
    const u1 = await db.query(
      `INSERT INTO users (username, password_hash) VALUES ('voter_a', 'x') RETURNING id`
    );
    const u2 = await db.query(
      `INSERT INTO users (username, password_hash) VALUES ('voter_b', 'x') RETURNING id`
    );
    const content = await db.query(
      `INSERT INTO contents (type, title, body, status, publish_at)
       VALUES ('news', '有互动的内容', '正文', 'published', now() - interval '2 hours')
       RETURNING id`
    );
    const contentId = content.rows[0].id;
    await db.query(
      `INSERT INTO user_content_interactions (user_id, content_id, interaction_type) VALUES
         ($1, $2, 1), ($3, $2, 1)`,
      [u1.rows[0].id, contentId, u2.rows[0].id]
    );
    // 一级评论 1 条 + 楼中楼回复 1 条（回复不计入 comment_count）
    const c1 = await db.query(
      `INSERT INTO comments (content_id, user_id, body) VALUES ($1, $2, '一级评论') RETURNING id`,
      [contentId, u1.rows[0].id]
    );
    await db.query(
      `INSERT INTO comments (content_id, user_id, body, parent_id) VALUES ($1, $2, '楼中楼回复', $3)`,
      [contentId, u2.rows[0].id, c1.rows[0].id]
    );

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents' });
    expect(res.statusCode).toBe(200);
    const items = res.json().data.items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ like_count: 2, comment_count: 1 });
  });

  it('无互动的内容返回 like_count=0、comment_count=0', async () => {
    const db = getTestPool();
    await db.query(
      `INSERT INTO contents (type, title, body, status, publish_at)
       VALUES ('news', '无互动内容', '正文', 'published', now() - interval '1 hour')`
    );
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents' });
    expect(res.statusCode).toBe(200);
    const items = res.json().data.items;
    expect(items[0]).toMatchObject({ like_count: 0, comment_count: 0 });
  });

  it('按 publish_at 倒序返回，最新的内容排在最前', async () => {
    const db = getTestPool();
    await db.query(`
      INSERT INTO contents (type, title, body, status, publish_at) VALUES
        ('news',   '先发的新闻', '正文', 'published', now() - interval '3 hours'),
        ('review', '后发的评测', '正文', 'published', now() - interval '1 hour'),
        ('post',   '中间的帖子', '正文', 'published', now() - interval '2 hours')
    `);

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents' });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.items.map((i: { title: string }) => i.title)).toEqual([
      '后发的评测',
      '中间的帖子',
      '先发的新闻',
    ]);
  });

  it('默认第 1 页、每页 10 条，并返回 total/page/limit/totalPages 元数据', async () => {
    const db = getTestPool();
    const values = Array.from({ length: 25 }, (_, i) =>
      `('news', '新闻${i + 1}', '正文', 'published', now() - interval '${25 - i} minutes')`
    ).join(',');
    await db.query(
      `INSERT INTO contents (type, title, body, status, publish_at) VALUES ${values}`
    );

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents' });

    const body = res.json();
    expect(body.data.items).toHaveLength(10);
    expect(body.data.total).toBe(25);
    expect(body.data.page).toBe(1);
    expect(body.data.limit).toBe(10);
    expect(body.data.totalPages).toBe(3);
    // 第 1 页应是最新 10 条
    expect(body.data.items[0].title).toBe('新闻25');
    expect(body.data.items[9].title).toBe('新闻16');
  });

  it('page=2 返回剩余条目', async () => {
    const db = getTestPool();
    const values = Array.from({ length: 25 }, (_, i) =>
      `('news', '新闻${i + 1}', '正文', 'published', now() - interval '${25 - i} minutes')`
    ).join(',');
    await db.query(
      `INSERT INTO contents (type, title, body, status, publish_at) VALUES ${values}`
    );

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents?page=2' });

    const body = res.json();
    expect(body.data.page).toBe(2);
    expect(body.data.items).toHaveLength(10);
    expect(body.data.items[0].title).toBe('新闻15');
  });

  it('limit=50 时单页返回全部，limit 白名单为 10/20/50', async () => {
    const db = getTestPool();
    const values = Array.from({ length: 35 }, (_, i) =>
      `('news', '新闻${i + 1}', '正文', 'published', now() - interval '${35 - i} minutes')`
    ).join(',');
    await db.query(
      `INSERT INTO contents (type, title, body, status, publish_at) VALUES ${values}`
    );

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents?page=1&limit=50' });
    const body = res.json();
    expect(body.data.items).toHaveLength(35);
    expect(body.data.limit).toBe(50);
    expect(body.data.totalPages).toBe(1);
  });

  it('limit=10 时每页只返回 10 条', async () => {
    const db = getTestPool();
    const values = Array.from({ length: 15 }, (_, i) =>
      `('news', '新闻${i + 1}', '正文', 'published', now() - interval '${15 - i} minutes')`
    ).join(',');
    await db.query(
      `INSERT INTO contents (type, title, body, status, publish_at) VALUES ${values}`
    );

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents?page=2&limit=10' });

    const body = res.json();
    expect(body.data.items).toHaveLength(5);
    expect(body.data.limit).toBe(10);
    expect(body.data.totalPages).toBe(2);
    expect(body.data.items[0].title).toBe('新闻5');
  });

  it('非法 page/limit 回退默认值，不报错', async () => {
    const db = getTestPool();
    const values = Array.from({ length: 3 }, (_, i) =>
      `('news', '新闻${i + 1}', '正文', 'published', now() - interval '${3 - i} minutes')`
    ).join(',');
    await db.query(
      `INSERT INTO contents (type, title, body, status, publish_at) VALUES ${values}`
    );

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'GET',
      url: '/api/contents?page=-1&limit=999',
    });

    const body = res.json();
    expect(res.statusCode).toBe(200);
    expect(body.data.page).toBe(1);
    expect(body.data.limit).toBe(10);
    expect(body.data.items).toHaveLength(3);
  });
});
