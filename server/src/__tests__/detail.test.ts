import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Pool } from 'pg';
import { buildApp } from '../app';
import { applyMigrations, getTestPool, truncateAll } from './helpers';

describe('内容详情 GET /api/contents/:id', () => {
  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await truncateAll();
  });

  afterAll(async () => {
    await (getTestPool() as Pool).end();
  });

  it('返回已发布内容的标题、正文与类型', async () => {
    const db = getTestPool();
    await db.query(`
      INSERT INTO contents (type, title, body, status, publish_at) VALUES
        ('news', 'GPT-5 发布', '正文内容', 'published', now() - interval '1 hour')
    `);

    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents/1' });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    expect(body.data.title).toBe('GPT-5 发布');
    expect(body.data.type).toBe('news');
    expect(body.data.body).toBe('正文内容');
  });

  it('查看不存在或未发布的内容时返回 404', async () => {
    const db = getTestPool();
    await db.query(`
      INSERT INTO contents (type, title, body, status, publish_at) VALUES
        ('post', '待审帖子', '正文', 'pending', now())
    `);

    const app = await buildApp({ pool: getTestPool() });
    const notExist = await app.inject({ method: 'GET', url: '/api/contents/99999' });
    const notPublished = await app.inject({ method: 'GET', url: '/api/contents/1' });

    expect(notExist.statusCode).toBe(404);
    expect(notExist.json().code).toBe(1);
    expect(notPublished.statusCode).toBe(404);
    expect(notPublished.json().code).toBe(1);
  });
});
