import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Pool } from 'pg';
import { buildApp } from '../app';
import { applyMigrations, getTestPool, truncateAll } from './helpers';

// 文件级钩子：连接池全文件共享，只建一次、只关一次
beforeAll(async () => {
  await applyMigrations();
});

beforeEach(async () => {
  await truncateAll();
});

afterAll(async () => {
  await (getTestPool() as Pool).end();
});

describe('评论列表 GET /api/contents/:id/comments', () => {
  it('返回一级评论按时间倒序（最新在前），楼层内回复保持正序', async () => {
    const db = getTestPool();
    await db.query(`INSERT INTO users (username, password_hash) VALUES ('alice', 'x'), ('bob', 'y')`);
    await db.query(`
      INSERT INTO contents (type, title, body, status, publish_at) VALUES
        ('news', '某新闻', '正文', 'published', now() - interval '2 hours')
    `);
    await db.query(`
      INSERT INTO comments (content_id, parent_id, root_id, user_id, body, created_at) VALUES
        (1, NULL, NULL, 1, '一楼评论', now() - interval '2 minutes'),
        (1, NULL, NULL, 2, '二楼评论', now() - interval '1 minute'),
        (1, 2,    2,    1, '回复二楼A', now() - interval '30 seconds'),
        (1, 2,    2,    2, '回复二楼B', now())
    `);

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents/1/comments' });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    // 一级评论倒序：新评论在前
    expect(body.data.items.map((i: { body: string }) => i.body)).toEqual(['二楼评论', '一楼评论']);
    const second = body.data.items[0];
    expect(second.username).toBe('bob');
    // 楼层内回复保持正序
    expect(second.replies.map((r: { body: string }) => r.body)).toEqual(['回复二楼A', '回复二楼B']);
    expect(second.replies[0].username).toBe('alice');
  });

  it('未发布内容的评论列表返回 404', async () => {
    const db = getTestPool();
    await db.query(`INSERT INTO users (username, password_hash) VALUES ('alice', 'x')`);
    await db.query(`
      INSERT INTO contents (type, title, body, status, publish_at) VALUES
        ('post', '待审帖子', '正文', 'pending', now())
    `);
    await db.query(`INSERT INTO comments (content_id, user_id, body) VALUES (1, 1, '提前评论')`);

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents/1/comments' });

    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe(1);
  });
});

describe('发评论 POST /api/contents/:id/comments', () => {
  let token = '';

  beforeEach(async () => {
    const app = await buildApp({ pool: getTestPool() });
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'alice', password: '123456' },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: '123456' },
    });
    const cookie = login.cookies.find(c => c.name === 'token');
    if (!cookie) throw new Error('登录未返回 token');
    token = cookie.value;
    await getTestPool().query(`
      INSERT INTO contents (type, title, body, status, publish_at) VALUES
        ('news', '某新闻', '正文', 'published', now() - interval '2 hours')
    `);
  });

  it('已登录用户可以发表一级评论', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/contents/1/comments',
      headers: { cookie: `token=${token}` },
      payload: { body: '第一条评论' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);
    const { rows } = await getTestPool().query(
      'SELECT user_id::int, body, parent_id, root_id FROM comments'
    );
    expect(rows).toEqual([{ user_id: 1, body: '第一条评论', parent_id: null, root_id: null }]);
  });

  it('未登录时返回 401', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/contents/1/comments',
      payload: { body: '匿名评论' },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe(1);
  });

  it('回复别人的评论时挂在同一楼层下', async () => {
    const db = getTestPool();
    await db.query(`INSERT INTO users (username, password_hash) VALUES ('bob', 'y')`);
    await db.query(`INSERT INTO comments (content_id, user_id, body) VALUES (1, 2, '一楼')`);

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/contents/1/comments',
      headers: { cookie: `token=${token}` },
      payload: { body: '回复一楼', parent_id: 1 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);
    const { rows } = await db.query(
      'SELECT body, parent_id::int, root_id::int FROM comments ORDER BY id'
    );
    expect(rows).toEqual([
      { body: '一楼', parent_id: null, root_id: null },
      { body: '回复一楼', parent_id: 1, root_id: 1 },
    ]);
  });

  it('对未发布内容发评论返回 404', async () => {
    await getTestPool().query(`UPDATE contents SET status = 'pending'`);
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/contents/1/comments',
      headers: { cookie: `token=${token}` },
      payload: { body: '偷偷评论' },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe(1);
  });
});
