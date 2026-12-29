import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Pool } from 'pg';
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

/** 注册并登录用户；isAdmin=true 时直接在库里把该用户提升为管理员 */
async function loginAs(
  app: import('fastify').FastifyInstance,
  username: string,
  isAdmin: boolean
): Promise<{ cookie: string; id: string }> {
  await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: '123456' },
  });
  if (isAdmin) {
    await getTestPool().query('UPDATE users SET role = $1 WHERE username = $2', [
      'admin',
      username,
    ]);
  }
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: '123456' },
  });
  const token = login.cookies.find(c => c.name === 'token');
  if (!token) throw new Error('登录失败：未拿到 token cookie');
  const { rows } = await getTestPool().query<{ id: string }>(
    'SELECT id FROM users WHERE username = $1',
    [username]
  );
  return { cookie: `token=${token.value}`, id: rows[0].id };
}

describe('用户管理 GET /api/admin/users', () => {
  it('管理员可查询用户列表（含角色/注册时间/发帖数）', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'admin', true);
    await loginAs(app, 'alice', false);
    // alice 发一篇帖子
    const { rows } = await getTestPool().query<{ id: string }>(
      "SELECT id FROM users WHERE username = 'alice'"
    );
    await getTestPool().query(
      "INSERT INTO contents (type, title, body, author_id, status) VALUES ('post', '标题', '正文', $1, 'pending')",
      [rows[0].id]
    );

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    const alice = body.data.items.find((u: { username: string }) => u.username === 'alice');
    expect(alice).toMatchObject({ username: 'alice', role: 'user', post_count: 1 });
    expect(typeof alice.created_at).toBe('string');
    const adminItem = body.data.items.find((u: { username: string }) => u.username === 'admin');
    expect(adminItem.post_count).toBe(0);
  });

  it('未登录访问用户列表返回 401', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });

    const res = await app.inject({ method: 'GET', url: '/api/admin/users' });

    expect(res.statusCode).toBe(401);
  });

  it('普通用户访问用户列表返回 403', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const user = await loginAs(app, 'bob', false);

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { cookie: user.cookie },
    });

    expect(res.statusCode).toBe(403);
  });
});

describe('用户管理 POST /api/admin/users', () => {
  it('管理员可创建账号并指定角色', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: admin.cookie },
      payload: { username: 'newbie', password: 'abc123', role: 'admin' },
    });

    expect(res.statusCode).toBe(200);
    const { rows } = await getTestPool().query<{ username: string; role: string }>(
      "SELECT username, role FROM users WHERE username = 'newbie'"
    );
    expect(rows).toEqual([{ username: 'newbie', role: 'admin' }]);
  });

  it('创建重名用户返回业务错误', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: admin.cookie },
      payload: { username: 'admin', password: 'abc123', role: 'user' },
    });

    expect(res.json().code).toBe(1);
    expect(res.json().message).toContain('已存在');
  });

  it('密码不足 6 位时创建失败', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: admin.cookie },
      payload: { username: 'shortpw', password: '123', role: 'user' },
    });

    expect(res.json().code).toBe(1);
    expect(res.json().message).toContain('6 位');
  });
});

describe('用户管理 PATCH /api/admin/users/:id/role', () => {
  it('管理员可切换用户角色', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'admin', true);
    const alice = await loginAs(app, 'alice', false);

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${alice.id}/role`,
      headers: { cookie: admin.cookie },
      payload: { role: 'admin' },
    });

    expect(res.statusCode).toBe(200);
    const { rows } = await getTestPool().query<{ role: string }>(
      "SELECT role FROM users WHERE username = 'alice'"
    );
    expect(rows[0].role).toBe('admin');
  });

  it('不能变更自己的角色', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${admin.id}/role`,
      headers: { cookie: admin.cookie },
      payload: { role: 'user' },
    });

    expect(res.json().code).toBe(1);
    const { rows } = await getTestPool().query<{ role: string }>(
      "SELECT role FROM users WHERE username = 'admin'"
    );
    expect(rows[0].role).toBe('admin');
  });

  it('角色值非法时返回业务错误', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'admin', true);
    const alice = await loginAs(app, 'alice', false);

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${alice.id}/role`,
      headers: { cookie: admin.cookie },
      payload: { role: 'superadmin' },
    });

    expect(res.json().code).toBe(1);
  });
});

describe('用户管理 POST /api/admin/users/:id/reset-password', () => {
  it('管理员可重置用户密码，新密码可登录', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'admin', true);
    const alice = await loginAs(app, 'alice', false);

    const res = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${alice.id}/reset-password`,
      headers: { cookie: admin.cookie },
      payload: { password: 'newpass99' },
    });

    expect(res.statusCode).toBe(200);
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: 'newpass99' },
    });
    expect(login.json().code).toBe(0);
    // 旧密码失效
    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: '123456' },
    });
    expect(oldLogin.json().code).toBe(1);
  });
});

describe('用户管理 DELETE /api/admin/users/:id', () => {
  it('删除用户时其帖子和评论一并删除', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'admin', true);
    const alice = await loginAs(app, 'alice', false);
    const bob = await loginAs(app, 'bob', false);
    // alice 发帖，alice 与 bob 各评论一次
    const content = await getTestPool().query<{ id: string }>(
      "INSERT INTO contents (type, title, body, author_id, status) VALUES ('post', '标题', '正文', $1, 'pending') RETURNING id",
      [alice.id]
    );
    await getTestPool().query(
      'INSERT INTO comments (content_id, user_id, body) VALUES ($1, $2, $3)',
      [content.rows[0].id, alice.id, 'alice 的评论']
    );
    await getTestPool().query(
      'INSERT INTO comments (content_id, user_id, body) VALUES ($1, $2, $3)',
      [content.rows[0].id, bob.id, 'bob 的评论']
    );
    // alice 在 admin 的内容下也评论过
    const adminContent = await getTestPool().query<{ id: string }>(
      "INSERT INTO contents (type, title, body, author_id, status) VALUES ('post', '管理员帖', '正文', $1, 'pending') RETURNING id",
      [admin.id]
    );
    await getTestPool().query(
      'INSERT INTO comments (content_id, user_id, body) VALUES ($1, $2, $3)',
      [adminContent.rows[0].id, alice.id, 'alice 在别处的评论']
    );

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${alice.id}`,
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(200);
    const pool = getTestPool();
    const users = await pool.query("SELECT 1 FROM users WHERE username = 'alice'");
    expect(users.rowCount).toBe(0);
    const contents = await pool.query("SELECT 1 FROM contents WHERE title = '标题'");
    expect(contents.rowCount).toBe(0);
    const comments = await pool.query("SELECT 1 FROM comments WHERE body LIKE 'alice%'");
    expect(comments.rowCount).toBe(0);
    // bob 与管理员不受影响，bob 的评论随内容删除而消失但 bob 本身还在
    const bobRows = await pool.query("SELECT 1 FROM users WHERE username = 'bob'");
    expect(bobRows.rowCount).toBe(1);
  });

  it('不能删除自己', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${admin.id}`,
      headers: { cookie: admin.cookie },
    });

    expect(res.json().code).toBe(1);
    const { rowCount } = await getTestPool().query("SELECT 1 FROM users WHERE username = 'admin'");
    expect(rowCount).toBe(1);
  });
});
