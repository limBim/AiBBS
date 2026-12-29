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

describe('注册 POST /api/auth/register', () => {
  it('用用户名和密码创建新用户，角色为普通用户', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'alice', password: '123456' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);

    const db = getTestPool();
    const { rows } = await db.query<{ username: string; role: string }>(
      'SELECT username, role FROM users'
    );
    expect(rows).toEqual([{ username: 'alice', role: 'user' }]);
  });

  it('用户名已存在时返回业务错误', async () => {
    const app = await buildApp({ pool: getTestPool() });
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'alice', password: '123456' },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'alice', password: '654321' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(body.message).toContain('已存在');
  });

  it('密码不足 6 位时返回业务错误', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'alice', password: '123' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(1);
  });
});

describe('登录 POST /api/auth/login', () => {
  beforeEach(async () => {
    const app = await buildApp({ pool: getTestPool() });
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'alice', password: '123456' },
    });
  });

  it('用户名密码正确时签发 httpOnly cookie 并返回用户信息', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: '123456' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    expect(body.data.username).toBe('alice');
    expect(body.data.role).toBe('user');
    const cookie = res.cookies.find(c => c.name === 'token');
    expect(cookie).toBeDefined();
    expect(cookie?.httpOnly).toBe(true);
  });

  it('密码错误时返回业务错误且不签发 cookie', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: 'wrong!' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(1);
    expect(res.json().message).toContain('用户名或密码错误');
    expect(res.cookies.find(c => c.name === 'token')).toBeUndefined();
  });
});

describe('退出 GET /api/auth/logout', () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it('退出时清除登录 cookie，浏览器端的 token 失效', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/auth/logout' });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);
    const cookie = res.cookies.find(c => c.name === 'token');
    expect(cookie).toBeDefined();
    // maxAge 为 0 或负数表示浏览器立即删除该 cookie
    expect(cookie?.maxAge).toBeLessThanOrEqual(0);
  });

  it('退出接口未登录时也可调用（幂等）', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/auth/logout' });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);
  });
});

describe('当前用户 GET /api/auth/me', () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it('登录后携带 cookie 访问返回当前用户信息', async () => {
    const app = await buildApp({ pool: getTestPool() });
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'bob', password: '123456' },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'bob', password: '123456' },
    });
    const token = login.cookies.find(c => c.name === 'token')?.value;

    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: `token=${token}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ username: 'bob', role: 'user' });
  });

  it('未登录时返回 null 用户', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/auth/me' });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);
    expect(res.json().data).toBeNull();
  });

  it('无效 token 时返回 null 用户', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: 'token=not-a-valid-token' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().data).toBeNull();
  });
});
