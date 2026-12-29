import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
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

describe('用户内容互动表 user_content_interactions', () => {
  it('同一用户对同一内容重复插入时，第二条因唯一约束失败', async () => {
    const pool = getTestPool();
    const user = await pool.query(
      "INSERT INTO users (username, password_hash) VALUES ('vote_user_a', 'x') RETURNING id"
    );
    const content = await pool.query(
      "INSERT INTO contents (type, title, body, status) VALUES ('news', 'OpenAI 发布 GPT-7 新模型公告', '正文内容', 'published') RETURNING id"
    );
    const userId = (user.rows[0] as { id: number }).id;
    const contentId = (content.rows[0] as { id: number }).id;

    // 首次插入成功（点赞 type=1）
    await pool.query(
      'INSERT INTO user_content_interactions (user_id, content_id, interaction_type) VALUES ($1, $2, 1)',
      [userId, contentId]
    );

    // 再次插入（点踩 type=-1）必须被 UNIQUE (user_id, content_id) 拦截
    await expect(
      pool.query(
        'INSERT INTO user_content_interactions (user_id, content_id, interaction_type) VALUES ($1, $2, -1)',
        [userId, contentId]
      )
    ).rejects.toMatchObject({ code: '23505' });
  });
});

/** 测试造数：注册并登录 bob（id=1，内容作者）与 alice（id=2，投票者），bob 发一篇已发布内容（id=1） */
async function seedAuthorAndVoter(): Promise<{ authorToken: string; voterToken: string }> {
  const app = await buildApp({ pool: getTestPool() });
  const tokens: Record<string, string> = {};
  for (const name of ['bob', 'alice']) {
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: name, password: '123456' },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: name, password: '123456' },
    });
    const cookie = login.cookies.find(c => c.name === 'token');
    if (!cookie) throw new Error(`用户 ${name} 登录未返回 token`);
    tokens[name] = cookie.value;
  }
  await getTestPool().query(`
    INSERT INTO contents (type, title, body, status, author_id) VALUES
      ('post', 'bob 发布的测试帖子标题', '正文内容', 'published', 1)
  `);
  return { authorToken: tokens['bob'], voterToken: tokens['alice'] };
}

/** 投票防刷限流为 1 秒/人/内容：状态机测试的连续操作用时钟 spy 每次推进 1.1s 模拟真实间隔 */
function startVoteClock(base = Date.now()): { advance: (ms: number) => void; restore: () => void } {
  const spy = vi.spyOn(Date, 'now').mockReturnValue(base);
  return {
    advance: ms => spy.mockReturnValue(base + ms),
    restore: () => spy.mockRestore(),
  };
}

describe('投票接口 POST /api/contents/:id/vote', () => {
  it('未登录投票返回 401', async () => {
    await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/contents/1/vote',
      payload: { type: 1 },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe(1);
  });

  it('无记录时点赞 → 插入 type=1，返回 myInteraction=1', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/contents/1/vote',
      headers: { cookie: `token=${voterToken}` },
      payload: { type: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ myInteraction: 1 });
    const { rows } = await getTestPool().query(
      'SELECT user_id::int, content_id::int, interaction_type FROM user_content_interactions'
    );
    expect(rows).toEqual([{ user_id: 2, content_id: 1, interaction_type: 1 }]);
  });

  it('已点赞再点赞 → 记录删除（取消），返回 myInteraction=0', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const clock = startVoteClock();
    try {
      await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: 1 },
      });
      clock.advance(1100);
      const res = await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: 1 },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().data).toEqual({ myInteraction: 0 });
      const { rowCount } = await getTestPool().query('SELECT 1 FROM user_content_interactions');
      expect(rowCount).toBe(0);
    } finally {
      clock.restore();
    }
  });

  it('已点赞再点踩 → 记录更新为 type=-1（仍一条），返回 myInteraction=-1', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const clock = startVoteClock();
    try {
      await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: 1 },
      });
      clock.advance(1100);
      const res = await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: -1 },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().data).toEqual({ myInteraction: -1 });
      const { rows } = await getTestPool().query(
        'SELECT interaction_type FROM user_content_interactions'
      );
      expect(rows).toEqual([{ interaction_type: -1 }]);
    } finally {
      clock.restore();
    }
  });

  it('已点踩再点赞 → 记录更新为 type=1，返回 myInteraction=1', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const clock = startVoteClock();
    try {
      await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: -1 },
      });
      clock.advance(1100);
      const res = await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: 1 },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().data).toEqual({ myInteraction: 1 });
      const { rows } = await getTestPool().query(
        'SELECT interaction_type FROM user_content_interactions'
      );
      expect(rows).toEqual([{ interaction_type: 1 }]);
    } finally {
      clock.restore();
    }
  });

  it('已点踩再点踩 → 记录删除（取消），返回 myInteraction=0', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const clock = startVoteClock();
    try {
      await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: -1 },
      });
      clock.advance(1100);
      const res = await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: -1 },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().data).toEqual({ myInteraction: 0 });
      const { rowCount } = await getTestPool().query('SELECT 1 FROM user_content_interactions');
      expect(rowCount).toBe(0);
    } finally {
      clock.restore();
    }
  });

  it('给自己的内容投票返回 403，不产生记录', async () => {
    const { authorToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/contents/1/vote',
      headers: { cookie: `token=${authorToken}` },
      payload: { type: 1 },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(1);
    const { rowCount } = await getTestPool().query('SELECT 1 FROM user_content_interactions');
    expect(rowCount).toBe(0);
  });

  it('投票类型不是 1 或 -1 时返回 400', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    for (const bad of [0, 2, 'like']) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: bad },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('对未发布内容投票返回 404', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    await getTestPool().query(`UPDATE contents SET status = 'pending'`);
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'POST',
      url: '/api/contents/1/vote',
      headers: { cookie: `token=${voterToken}` },
      payload: { type: 1 },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe(1);
  });

  it('并发两次点赞 → 仅落一条记录，第二次返回 409 重复提示而非 500', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    // 确定性并发模拟（纯测试侧，不改生产代码）：
    // 1) 两个请求的状态机 SELECT 都到达后，第二个先真实执行（此时无任何 INSERT，必见"无记录"）；
    // 2) 第一个的 SELECT 挂到第二个完成后才执行（同样必见"无记录"）；
    // 3) 两个 SELECT 都完成后才放行返回 → 两个 INSERT 必然并发竞争唯一键 → 一个 23505
    const db = getTestPool();
    const origQuery = db.query.bind(db);
    let selectCount = 0;
    let selectDone = 0;
    let resolveReq1Go: () => void = () => {};
    const req1Go = new Promise<void>(r => { resolveReq1Go = r; });
    let resolveBothGo: () => void = () => {};
    const bothGo = new Promise<void>(r => { resolveBothGo = r; });
    const VOTE_SELECT = 'SELECT interaction_type FROM user_content_interactions';
    db.query = (async (text: unknown, values?: unknown[]) => {
      const t = typeof text === 'string' ? text : '';
      if (t.includes(VOTE_SELECT)) {
        selectCount++;
        if (selectCount === 1) {
          // req1：等 req2 的 SELECT 真实执行完毕后再执行自己（期间无 INSERT，必见无记录）
          await req1Go;
          const result = await origQuery(text as string, values as unknown[]);
          selectDone++;
          if (selectDone === 2) resolveBothGo();
          return result;
        }
        // req2：先真实执行（必见无记录），放行 req1，但结果挂住直到 req1 的 SELECT 也完成
        const result = await origQuery(text as string, values as unknown[]);
        selectDone++;
        resolveReq1Go();
        if (selectDone === 2) resolveBothGo();
        await bothGo;
        return result;
      }
      return origQuery(text as string, values as unknown[]);
    }) as unknown as typeof db.query;
    let results;
    try {
      results = await Promise.all(
        [1, 2].map(() =>
          app.inject({
            method: 'POST',
            url: '/api/contents/1/vote',
            headers: { cookie: `token=${voterToken}` },
            payload: { type: 1 },
          })
        )
      );
    } finally {
      db.query = origQuery;
    }
    const codes = results.map(r => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
    const failed = results.find(r => r.statusCode === 409);
    expect(failed?.json().code).toBe(1);
    expect(failed?.json().message).toContain('重复');
    const { rowCount } = await db.query('SELECT 1 FROM user_content_interactions');
    expect(rowCount).toBe(1);
  });
});

describe('互动查询接口 GET /api/contents/:id/interactions', () => {
  it('无任何投票时返回 0/0/0（未登录访问）', async () => {
    await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents/1/interactions' });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ likeCount: 0, dislikeCount: 0, myInteraction: 0 });
  });

  it('多人投票后计数正确：赞踩各 1，登录者 myInteraction=1，未登录者 myInteraction=0', async () => {
    const { authorToken, voterToken } = await seedAuthorAndVoter();
    // alice 赞、bob 踩（bob 是作者，用第二个用户绕开自投限制：再注册 carol 才能踩？bob 自投会被 403）
    // 改为：alice 赞、carol 踩
    const app = await buildApp({ pool: getTestPool() });
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'carol', password: '123456' },
    });
    const carolLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'carol', password: '123456' },
    });
    const carolCookie = carolLogin.cookies.find(c => c.name === 'token');
    if (!carolCookie) throw new Error('carol 登录未返回 token');

    await app.inject({
      method: 'POST',
      url: '/api/contents/1/vote',
      headers: { cookie: `token=${voterToken}` },
      payload: { type: 1 },
    });
    await app.inject({
      method: 'POST',
      url: '/api/contents/1/vote',
      headers: { cookie: `token=${carolCookie.value}` },
      payload: { type: -1 },
    });

    const mine = await app.inject({
      method: 'GET',
      url: '/api/contents/1/interactions',
      headers: { cookie: `token=${voterToken}` },
    });
    expect(mine.statusCode).toBe(200);
    expect(mine.json().data).toEqual({ likeCount: 1, dislikeCount: 1, myInteraction: 1 });

    const guest = await app.inject({ method: 'GET', url: '/api/contents/1/interactions' });
    expect(guest.statusCode).toBe(200);
    expect(guest.json().data).toEqual({ likeCount: 1, dislikeCount: 1, myInteraction: 0 });

    // 作者（bob）查询：自己没投过，myInteraction=0
    const author = await app.inject({
      method: 'GET',
      url: '/api/contents/1/interactions',
      headers: { cookie: `token=${authorToken}` },
    });
    expect(author.json().data).toEqual({ likeCount: 1, dislikeCount: 1, myInteraction: 0 });
  });

  it('投票后取消，计数回到 0 且 myInteraction=0', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const clock = startVoteClock();
    try {
      await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: 1 },
      });
      clock.advance(1100);
      await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: 1 },
      });
      const res = await app.inject({
        method: 'GET',
        url: '/api/contents/1/interactions',
        headers: { cookie: `token=${voterToken}` },
      });
      expect(res.json().data).toEqual({ likeCount: 0, dislikeCount: 0, myInteraction: 0 });
    } finally {
      clock.restore();
    }
  });

  it('内容不存在或未发布时返回 404', async () => {
    await seedAuthorAndVoter();
    await getTestPool().query(`UPDATE contents SET status = 'pending'`);
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({ method: 'GET', url: '/api/contents/1/interactions' });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe(1);
  });

  it('携带过期/无效 token 查询时视作未登录，myInteraction=0 而非 401', async () => {
    await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const res = await app.inject({
      method: 'GET',
      url: '/api/contents/1/interactions',
      headers: { cookie: 'token=not-a-valid-jwt' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ likeCount: 0, dislikeCount: 0, myInteraction: 0 });
  });
});

describe('投票防刷限流 POST /api/contents/:id/vote', () => {
  it('同一用户同一内容 1 秒内连续投票 → 第二次返回 429，超过窗口后恢复 200', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    const base = Date.now();
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(base);
    try {
      // T0：首次投票成功
      const first = await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: 1 },
      });
      expect(first.statusCode).toBe(200);

      // T0+500ms：窗口内第二次投票被限流
      nowSpy.mockReturnValue(base + 500);
      const second = await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: -1 },
      });
      expect(second.statusCode).toBe(429);
      expect(second.json().code).toBe(1);
      expect(second.json().message).toContain('频繁');

      // T0+1.1s：窗口外恢复，反向切换成功
      nowSpy.mockReturnValue(base + 1100);
      const third = await app.inject({
        method: 'POST',
        url: '/api/contents/1/vote',
        headers: { cookie: `token=${voterToken}` },
        payload: { type: -1 },
      });
      expect(third.statusCode).toBe(200);
      expect(third.json().data).toEqual({ myInteraction: -1 });
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('限流按用户隔离：alice 投票后 bob 立即投票不受影响', async () => {
    const { voterToken } = await seedAuthorAndVoter();
    const app = await buildApp({ pool: getTestPool() });
    // alice 先投
    await app.inject({
      method: 'POST',
      url: '/api/contents/1/vote',
      headers: { cookie: `token=${voterToken}` },
      payload: { type: 1 },
    });
    // 注册 carol 并立即投同一内容（真实时间下与 alice 间隔远小于 1s）
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'carol', password: '123456' },
    });
    const carolLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'carol', password: '123456' },
    });
    const carolCookie = carolLogin.cookies.find(c => c.name === 'token');
    if (!carolCookie) throw new Error('carol 登录未返回 token');
    const res = await app.inject({
      method: 'POST',
      url: '/api/contents/1/vote',
      headers: { cookie: `token=${carolCookie.value}` },
      payload: { type: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ myInteraction: 1 });
  });
});
