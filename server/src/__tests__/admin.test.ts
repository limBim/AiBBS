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

/** 注册并登录用户；isAdmin=true 时直接在库里把该用户提升为管理员 */
async function loginAs(
  app: FastifyInstance,
  username: string,
  isAdmin: boolean
): Promise<{ cookie: string }> {
  await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: '123456' },
  });
  if (isAdmin) {
    await getTestPool().query('UPDATE users SET role = $1 WHERE username = $2', ['admin', username]);
  }
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: '123456' },
  });
  const token = login.cookies.find(c => c.name === 'token');
  if (!token) throw new Error('登录失败：未拿到 token cookie');
  return { cookie: `token=${token.value}` };
}

/** 以登录用户身份发一条待审核帖 */
async function createPendingPost(
  app: FastifyInstance,
  cookie: string,
  title: string
): Promise<number> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/contents',
    headers: { cookie },
    payload: { title, body: '正文占位' },
  });
  if (res.json().code !== 0) throw new Error(`发帖失败：${res.json().message}`);
  return res.json().data.id as number;
}

describe('管理员待审核列表 GET /api/admin/contents', () => {
  it('管理员能看到全部待审核内容，不包含已发布内容', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);
    const alice = await loginAs(app, 'alice', false);
    const bob = await loginAs(app, 'bob', false);

    await createPendingPost(app, alice.cookie, '求推荐本地跑模型');
    await createPendingPost(app, bob.cookie, '分享一个 prompt 技巧');
    // 一条已发布内容，不应出现在待审核列表
    await getTestPool().query(
      `INSERT INTO contents (type, title, body, author_id, status, publish_at)
       VALUES ('news', '已发布的新闻', 'n', 1, 'published', now())`
    );

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/contents?status=pending',
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    const titles = (body.data.items as { title: string }[]).map(item => item.title);
    expect(titles).toEqual(['分享一个 prompt 技巧', '求推荐本地跑模型']);
  });

  it('普通用户访问待审核列表返回 403', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const alice = await loginAs(app, 'alice', false);

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/contents?status=pending',
      headers: { cookie: alice.cookie },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(1);
  });

  it('未登录访问待审核列表返回 401', async () => {
    const app = await buildApp({ pool: getTestPool() });

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/contents?status=pending',
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe(1);
  });
});

describe('审核通过 POST /api/admin/contents/:id/approve', () => {
  it('管理员通过后内容变为已发布并进入信息流', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);
    const alice = await loginAs(app, 'alice', false);
    const postId = await createPendingPost(app, alice.cookie, '待通过的第一帖');

    const res = await app.inject({
      method: 'POST',
      url: `/api/admin/contents/${postId}/approve`,
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);

    const { rows } = await getTestPool().query<{ status: string; publish_at: Date | null }>(
      'SELECT status, publish_at FROM contents WHERE id = $1',
      [postId]
    );
    expect(rows[0].status).toBe('published');
    expect(rows[0].publish_at).not.toBeNull();

    const feed = await app.inject({ method: 'GET', url: '/api/contents' });
    const titles = (feed.json().data.items as { title: string }[]).map(item => item.title);
    expect(titles).toContain('待通过的第一帖');
  });

  it('普通用户执行通过操作返回 403', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const alice = await loginAs(app, 'alice', false);
    const postId = await createPendingPost(app, alice.cookie, '不该被通过的帖');

    const res = await app.inject({
      method: 'POST',
      url: `/api/admin/contents/${postId}/approve`,
      headers: { cookie: alice.cookie },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(1);
  });

  it('通过不存在的内容返回 404', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/contents/999/approve',
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe(1);
  });
});

describe('审核拒绝 POST /api/admin/contents/:id/reject', () => {
  it('管理员拒绝后内容变为已拒绝并记录理由，不出现在信息流', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);
    const alice = await loginAs(app, 'alice', false);
    const postId = await createPendingPost(app, alice.cookie, '将被拒绝的帖');

    const res = await app.inject({
      method: 'POST',
      url: `/api/admin/contents/${postId}/reject`,
      headers: { cookie: admin.cookie },
      payload: { reason: '内容与 AI 主题无关' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);

    const { rows } = await getTestPool().query<{ status: string; reject_reason: string | null }>(
      'SELECT status, reject_reason FROM contents WHERE id = $1',
      [postId]
    );
    expect(rows[0].status).toBe('rejected');
    expect(rows[0].reject_reason).toBe('内容与 AI 主题无关');

    const feed = await app.inject({ method: 'GET', url: '/api/contents' });
    const titles = (feed.json().data.items as { title: string }[]).map(item => item.title);
    expect(titles).not.toContain('将被拒绝的帖');
  });

  it('普通用户执行拒绝操作返回 403', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const alice = await loginAs(app, 'alice', false);
    const postId = await createPendingPost(app, alice.cookie, '不该被拒绝的帖');

    const res = await app.inject({
      method: 'POST',
      url: `/api/admin/contents/${postId}/reject`,
      headers: { cookie: alice.cookie },
      payload: { reason: '越权操作' },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(1);
  });

  it('拒绝不存在的内容返回 404', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/contents/999/reject',
      headers: { cookie: admin.cookie },
      payload: { reason: '内容不存在' },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe(1);
  });
});

describe('管理员录入内容 POST /api/admin/contents', () => {
  it('管理员录入新闻直接发布并出现在信息流', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/contents',
      headers: { cookie: admin.cookie },
      payload: {
        type: 'news',
        title: '手录新闻占位',
        body: '新闻正文',
        source_url: 'https://example.com/a',
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);

    const { rows } = await getTestPool().query<{
      type: string;
      status: string;
      publish_at: Date | null;
      source_url: string | null;
    }>('SELECT type, status, publish_at, source_url FROM contents');
    expect(rows).toHaveLength(1);
    expect(rows[0].type).toBe('news');
    expect(rows[0].status).toBe('published');
    expect(rows[0].publish_at).not.toBeNull();
    expect(rows[0].source_url).toBe('https://example.com/a');

    const feed = await app.inject({ method: 'GET', url: '/api/contents' });
    const titles = (feed.json().data.items as { title: string }[]).map(item => item.title);
    expect(titles).toContain('手录新闻占位');
  });

  it('管理员录入评测直接发布，来源链接缺省为空', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/contents',
      headers: { cookie: admin.cookie },
      payload: { type: 'review', title: '手录评测占位', body: '评测正文' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);

    const { rows } = await getTestPool().query<{ type: string; status: string; source_url: string | null }>(
      'SELECT type, status, source_url FROM contents'
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].type).toBe('review');
    expect(rows[0].status).toBe('published');
    expect(rows[0].source_url).toBeNull();
  });

  it('type 为 post 或非法值时返回业务错误且不入库', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    for (const type of ['post', 'garbage']) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/admin/contents',
        headers: { cookie: admin.cookie },
        payload: { type, title: '非法类型', body: '正文' },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().code).toBe(1);
    }

    const { rows } = await getTestPool().query('SELECT 1 FROM contents');
    expect(rows).toHaveLength(0);
  });

  it('普通用户录入返回 403', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const alice = await loginAs(app, 'alice', false);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/contents',
      headers: { cookie: alice.cookie },
      payload: { type: 'news', title: '越权录入', body: '正文' },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(1);
  });

  it('未登录录入返回 401', async () => {
    const app = await buildApp({ pool: getTestPool() });

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/contents',
      payload: { type: 'news', title: '无登录录入', body: '正文' },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe(1);
  });

  it('标题为空时返回业务错误且不入库', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/contents',
      headers: { cookie: admin.cookie },
      payload: { type: 'news', title: '   ', body: '正文' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(1);
    expect(res.json().message).toContain('标题');

    const { rows } = await getTestPool().query('SELECT 1 FROM contents');
    expect(rows).toHaveLength(0);
  });
});

describe('文章维护', () => {
  /** 注册并登录用户；isAdmin=true 时直接在库里把该用户提升为管理员 */
  async function loginAs(
    app: FastifyInstance,
    username: string,
    isAdmin: boolean
  ): Promise<{ cookie: string }> {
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
    return { cookie: `token=${token.value}` };
  }

  /** 直接在库里插入一条指定状态的内容，返回其 id */
  async function insertContent(
    title: string,
    status: string
  ): Promise<number> {
    const { rows } = await getTestPool().query<{ id: number }>(
      `INSERT INTO contents (type, title, body, author_id, status, publish_at)
       VALUES ('news', $1, '正文', NULL, $2, CASE WHEN $2 = 'published' THEN now() ELSE NULL END)
       RETURNING id`,
      [title, status]
    );
    return rows[0].id;
  }

  it('管理员维护列表可按状态过滤，不带参数时返回全部文章', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);
    await insertContent('已发布的', 'published');
    await insertContent('待审核的', 'pending');
    await insertContent('被拒绝的', 'rejected');

    const all = await app.inject({
      method: 'GET',
      url: '/api/admin/contents',
      headers: { cookie: admin.cookie },
    });
    expect(all.statusCode).toBe(200);
    // 列表按创建时间倒序（最新在前）
    const titles = (all.json().data.items as { title: string }[]).map(i => i.title);
    expect(titles).toEqual(['被拒绝的', '待审核的', '已发布的']);

    const published = await app.inject({
      method: 'GET',
      url: '/api/admin/contents?status=published',
      headers: { cookie: admin.cookie },
    });
    expect((published.json().data.items as { title: string }[]).map(i => i.title)).toEqual([
      '已发布的',
    ]);
  });

  it('管理员下架已发布文章后从信息流消失', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);
    const id = await insertContent('将被下架的', 'published');

    const res = await app.inject({
      method: 'POST',
      url: `/api/admin/contents/${id}/offline`,
      headers: { cookie: admin.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);

    const { rows } = await getTestPool().query<{ status: string }>(
      'SELECT status FROM contents WHERE id = $1',
      [id]
    );
    expect(rows[0].status).toBe('offline');

    const feed = await app.inject({ method: 'GET', url: '/api/contents' });
    const titles = (feed.json().data.items as { title: string }[]).map(i => i.title);
    expect(titles).not.toContain('将被下架的');
  });

  it('管理员可恢复下架文章回到信息流', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);
    const id = await insertContent('下架后恢复的', 'published');
    await app.inject({
      method: 'POST',
      url: `/api/admin/contents/${id}/offline`,
      headers: { cookie: admin.cookie },
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/admin/contents/${id}/restore`,
      headers: { cookie: admin.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);

    const feed = await app.inject({ method: 'GET', url: '/api/contents' });
    const titles = (feed.json().data.items as { title: string }[]).map(i => i.title);
    expect(titles).toContain('下架后恢复的');
  });

  it('普通用户执行下架操作返回 403', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const alice = await loginAs(app, 'alice', false);
    const id = await insertContent('普通用户试图下架', 'published');

    const res = await app.inject({
      method: 'POST',
      url: `/api/admin/contents/${id}/offline`,
      headers: { cookie: alice.cookie },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(1);
  });

  it('管理员删除文章时其评论一并删除', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);
    await getTestPool().query(`INSERT INTO users (username, password_hash) VALUES ('alice', 'x')`);
    const id = await insertContent('将被删除的', 'published');
    await getTestPool().query(
      `INSERT INTO comments (content_id, user_id, body) VALUES ($1, 1, '评论一'), ($1, 1, '评论二')`,
      [id]
    );

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/admin/contents/${id}`,
      headers: { cookie: admin.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);

    const content = await getTestPool().query('SELECT 1 FROM contents WHERE id = $1', [id]);
    expect(content.rowCount).toBe(0);
    const comments = await getTestPool().query('SELECT 1 FROM comments WHERE content_id = $1', [
      id,
    ]);
    expect(comments.rowCount).toBe(0);
  });

  it('未登录访问维护列表返回 401', async () => {
    const app = await buildApp({ pool: getTestPool() });

    const res = await app.inject({ method: 'GET', url: '/api/admin/contents' });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe(1);
  });
});
