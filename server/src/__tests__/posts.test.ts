import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { type FastifyInstance } from 'fastify';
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

/** 注册并登录一个普通用户，返回携带 token cookie 的请求头 */
async function loginAsUser(app: FastifyInstance, username: string): Promise<{ cookie: string }> {
  await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: '123456' },
  });
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: '123456' },
  });
  const token = login.cookies.find(c => c.name === 'token');
  if (!token) throw new Error('登录失败：未拿到 token cookie');
  return { cookie: `token=${token.value}` };
}

describe('用户发帖 POST /api/contents', () => {
  it('登录用户发帖成功，内容进入待审核状态', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const { cookie } = await loginAsUser(app, 'alice');

    const res = await app.inject({
      method: 'POST',
      url: '/api/contents',
      headers: { cookie },
      payload: { title: '第一次发帖', body: 'AI 真好用' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    expect(body.data.id).toBeDefined();

    const db = getTestPool();
    const { rows } = await db.query<{
      type: string;
      status: string;
      title: string;
      author_id: string;
    }>('SELECT type, status, title, author_id FROM contents');
    expect(rows).toHaveLength(1);
    expect(rows[0].type).toBe('post');
    expect(rows[0].status).toBe('pending');
    expect(rows[0].title).toBe('第一次发帖');
  });

  it('未登录时发帖返回 401', async () => {
    const app = await buildApp({ pool: getTestPool() });

    const res = await app.inject({
      method: 'POST',
      url: '/api/contents',
      payload: { title: '无登录发帖', body: '不应成功' },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe(1);
  });

  it('标题为空时返回业务错误且不入库', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const { cookie } = await loginAsUser(app, 'alice');

    const res = await app.inject({
      method: 'POST',
      url: '/api/contents',
      headers: { cookie },
      payload: { title: '   ', body: '有正文但没标题' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(body.message).toContain('标题');

    const { rows } = await getTestPool().query('SELECT 1 FROM contents');
    expect(rows).toHaveLength(0);
  });
});
