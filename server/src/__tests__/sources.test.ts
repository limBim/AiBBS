import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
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
  await getTestPool().query('TRUNCATE crawl_sources RESTART IDENTITY CASCADE');
});

afterEach(() => {
  vi.unstubAllGlobals();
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

// pubDate 用 1 小时前：时间窗过滤会丢弃早于 48 小时的旧文，固定日期随着时间流逝会失效
const MOCK_PUB_DATE = new Date(Date.now() - 3600 * 1000).toUTCString();
const MOCK_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel>
    <item><title>Mock RSS：大模型发布</title><link>https://mock.com/1</link><pubDate>${MOCK_PUB_DATE}</pubDate><description>mock body</description></item>
    <item><title>周末钓鱼好去处</title><link>https://mock.com/2</link></item>
  </channel></rss>`;

describe('抓取源管理 API /api/admin/crawl-sources', () => {
  it('管理员可查询源列表（含 type/url/limit/enabled 字段）', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);
    await getTestPool().query(
      `INSERT INTO crawl_sources (name, type, url) VALUES ('预置源', 'rss', 'https://p.com/rss')`
    );

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/crawl-sources',
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(200);
    const items = res.json().data.items as {
      name: string;
      type: string;
      url: string;
      limit_count: number;
      enabled: boolean;
    }[];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: '预置源',
      type: 'rss',
      url: 'https://p.com/rss',
      limit_count: 10,
      enabled: true,
    });
  });

  it('管理员可新增源，limit_count 缺省为 10', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/crawl-sources',
      headers: { cookie: admin.cookie },
      payload: { name: '36kr', type: 'rss', url: 'https://36kr.com/feed' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);
    const { rows } = await getTestPool().query<{ limit_count: number; enabled: boolean }>(
      'SELECT limit_count, enabled FROM crawl_sources WHERE name = $1',
      ['36kr']
    );
    expect(rows[0].limit_count).toBe(10);
    expect(rows[0].enabled).toBe(true);
  });

  it('type 非 hn_algolia/rss 时返回业务错误', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/crawl-sources',
      headers: { cookie: admin.cookie },
      payload: { name: 'x', type: 'web', url: 'https://x.com' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(1);
  });

  it('管理员可修改源的启用状态与条数', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/crawl-sources',
      headers: { cookie: admin.cookie },
      payload: { name: '可编辑源', type: 'rss', url: 'https://e.com/rss' },
    });
    const id = created.json().data.id;

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/admin/crawl-sources/${id}`,
      headers: { cookie: admin.cookie },
      payload: { enabled: false, limit_count: 5 },
    });

    expect(res.statusCode).toBe(200);
    const { rows } = await getTestPool().query<{ enabled: boolean; limit_count: number }>(
      'SELECT enabled, limit_count FROM crawl_sources WHERE id = $1',
      [id]
    );
    expect(rows[0].enabled).toBe(false);
    expect(rows[0].limit_count).toBe(5);
  });

  it('管理员可删除源', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);
    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/crawl-sources',
      headers: { cookie: admin.cookie },
      payload: { name: '待删源', type: 'rss', url: 'https://d.com/rss' },
    });
    const id = created.json().data.id;

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/admin/crawl-sources/${id}`,
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(200);
    const { rowCount } = await getTestPool().query('SELECT 1 FROM crawl_sources WHERE id = $1', [
      id,
    ]);
    expect(rowCount).toBe(0);
  });

  it('普通用户访问源管理返回 403', async () => {
    const app = await buildApp({ pool: getTestPool() });
    const alice = await loginAs(app, 'alice', false);

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/crawl-sources',
      headers: { cookie: alice.cookie },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(1);
  });
});

describe('配置 RSS 源后触发抓取', () => {
  it('新增 rss 源并触发抓取后，content 表新增记录且标题正确', async () => {
    // mock 全局 fetch：命中 mock 源 URL 时返回 RSS XML
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const href = String(url);
      if (href.includes('mock.com/rss')) {
        return { ok: true, text: async () => MOCK_RSS_XML };
      }
      return { ok: false, status: 404, text: async () => '' };
    });

    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/crawl-sources',
      headers: { cookie: admin.cookie },
      payload: { name: 'Mock RSS 源', type: 'rss', url: 'https://mock.com/rss' },
    });
    expect(created.json().code).toBe(0);

    const run = await app.inject({
      method: 'POST',
      url: '/api/admin/crawler/run',
      headers: { cookie: admin.cookie },
    });
    expect(run.statusCode).toBe(200);
    expect(run.json().code).toBe(0);
    const mockResult = (run.json().data.results as {
      source: string;
      inserted: number;
    }[]).find(r => r.source === 'Mock RSS 源');
    // RSS 两条中只有 AI 相关的 1 条入库
    expect(mockResult?.inserted).toBe(1);

    const { rows } = await getTestPool().query<{ title: string; publish_at: Date }>(
      'SELECT title, publish_at FROM contents WHERE source_url = $1',
      ['https://mock.com/1']
    );
    expect(rows[0].title).toBe('Mock RSS：大模型发布');
    expect(rows[0].publish_at.getTime()).toBe(new Date(MOCK_PUB_DATE).getTime());
  });

  it('抓取遵循源的条数上限（limit_count=1 时只抓 1 条）', async () => {
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const href = String(url);
      if (href.includes('mock.com/rss')) {
        return { ok: true, text: async () => MOCK_RSS_XML };
      }
      return { ok: false, status: 404, text: async () => '' };
    });

    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    await app.inject({
      method: 'POST',
      url: '/api/admin/crawl-sources',
      headers: { cookie: admin.cookie },
      payload: {
        name: '限条数源',
        type: 'rss',
        url: 'https://mock.com/rss',
        limit_count: 1,
      },
    });

    const run = await app.inject({
      method: 'POST',
      url: '/api/admin/crawler/run',
      headers: { cookie: admin.cookie },
    });
    const result = (run.json().data.results as { source: string; fetched: number }[]).find(
      r => r.source === '限条数源'
    );
    // RSS 两条被 limit 截断为 1 条
    expect(result?.fetched).toBe(1);
  });

  it('RSSHub 官方实例抓取失败时自动换备用公共实例重试', async () => {
    // 官方 rsshub.app 拒绝响应，备用实例正常返回
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const href = String(url);
      if (href.startsWith('https://rsshub.app/')) {
        return { ok: false, status: 503, text: async () => 'rate limited' };
      }
      if (href.startsWith('https://rsshub.bestblogs.dev/')) {
        return { ok: true, text: async () => MOCK_RSS_XML };
      }
      return { ok: false, status: 404, text: async () => '' };
    });

    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);

    await app.inject({
      method: 'POST',
      url: '/api/admin/crawl-sources',
      headers: { cookie: admin.cookie },
      payload: {
        name: '掘金热榜',
        type: 'rss',
        url: 'https://rsshub.app/juejin/trending/all/weekly',
      },
    });

    const run = await app.inject({
      method: 'POST',
      url: '/api/admin/crawler/run',
      headers: { cookie: admin.cookie },
    });

    expect(run.json().code).toBe(0);
    const result = (run.json().data.results as {
      source: string;
      inserted: number;
      error?: string;
    }[]).find(r => r.source === '掘金热榜');
    // 备用实例生效：AI 相关条目成功入库，无 error
    expect(result?.inserted).toBe(1);
    expect(result?.error).toBeUndefined();

    const { rowCount } = await getTestPool().query(
      'SELECT 1 FROM contents WHERE source_url = $1',
      ['https://mock.com/1']
    );
    expect(rowCount).toBe(1);
  });

  it('抓取请求携带浏览器 User-Agent（官方源防反爬）', async () => {
    const captured: { url: string; ua?: string }[] = [];
    vi.stubGlobal(
      'fetch',
      async (url: string | URL, init?: { headers?: Record<string, string> }) => {
        captured.push({ url: String(url), ua: init?.headers?.['user-agent'] });
        if (String(url).includes('mock.com/rss')) {
          return { ok: true, text: async () => MOCK_RSS_XML };
        }
        return { ok: false, status: 404, text: async () => '' };
      }
    );

    const app = await buildApp({ pool: getTestPool() });
    const admin = await loginAs(app, 'admin', true);
    await app.inject({
      method: 'POST',
      url: '/api/admin/crawl-sources',
      headers: { cookie: admin.cookie },
      payload: { name: 'UA 验证源', type: 'rss', url: 'https://mock.com/rss' },
    });

    await app.inject({
      method: 'POST',
      url: '/api/admin/crawler/run',
      headers: { cookie: admin.cookie },
    });

    const hit = captured.find(c => c.url.includes('mock.com/rss'));
    expect(hit?.ua).toContain('Mozilla/5.0');
  });
});
