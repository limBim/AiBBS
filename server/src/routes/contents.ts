import { type FastifyInstance } from 'fastify';
import jwt from 'jsonwebtoken';
import { type Pool } from 'pg';
import { ok, fail } from '../response';

/** 信息流每页条数可选项（用户可在前端指定 10/20/50/100） */
const PAGE_SIZES = [10, 20, 50] as const;
const DEFAULT_PAGE_SIZE = 10;

/** 内容相关路由：信息流 + 详情 */
export function registerContentsRoutes(app: FastifyInstance, pool: Pool): void {
  // 投票防刷：同一用户对同一内容 1 秒内只允许一次成功切换（内存限流，不引入 Redis）。
  // 限流器挂在 app 闭包内：多实例天然隔离（测试各自 buildApp 不互扰），时间戳仅在状态机成功后写入，
  // 并发唯一冲突（409）不计入限流窗口；容量上限时清理过期 key 防内存无限增长
  const VOTE_WINDOW_MS = 1000;
  const VOTE_MAP_MAX = 10000;
  const voteLastSuccessAt = new Map<string, number>();
  function markVoteSuccess(key: string): void {
    if (voteLastSuccessAt.size >= VOTE_MAP_MAX) {
      const now = Date.now();
      for (const [k, t] of voteLastSuccessAt) {
        if (now - t >= VOTE_WINDOW_MS) voteLastSuccessAt.delete(k);
      }
    }
    voteLastSuccessAt.set(key, Date.now());
  }

  // 首页信息流：只返回 published 内容，按 publish_at 倒序混排三类内容，支持分页
  app.get('/api/contents', async (req) => {
    try {
      const q = (req.query ?? {}) as { page?: string; limit?: string };
      const pageRaw = Number(q.page);
      const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
      const sizeRaw = Number(q.limit);
      const pageSize = (PAGE_SIZES as readonly number[]).includes(sizeRaw) ? sizeRaw : DEFAULT_PAGE_SIZE;

      const totalRes = await pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM contents WHERE status = 'published'`
      );
      const total = Number(totalRes.rows[0].total);
      const { rows } = await pool.query(
        `SELECT id, type, title, body, cover_url, status, publish_at,
           (SELECT COUNT(*)::int FROM user_content_interactions i
             WHERE i.content_id = c.id AND i.interaction_type = 1) AS like_count,
           (SELECT COUNT(*)::int FROM comments cm
             WHERE cm.content_id = c.id AND cm.parent_id IS NULL) AS comment_count
           FROM contents c
          WHERE status = 'published'
          ORDER BY publish_at DESC
          LIMIT $1 OFFSET $2`,
        [pageSize, (page - 1) * pageSize]
      );
      return ok({
        items: rows,
        total,
        page,
        limit: pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '查询信息流失败');
    }
  });

  // 内容详情：只返回 published 内容，不存在或未发布一律 404
  app.get('/api/contents/:id', async (req, reply) => {
    try {
      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('内容不存在');
      }
      const { rows } = await pool.query(
        `SELECT id, type, title, body, cover_url, body_images, status, publish_at, source_url, created_at
           FROM contents
          WHERE id = $1 AND status = 'published'`,
        [id]
      );
      if (rows.length === 0) {
        reply.code(404);
        return fail('内容不存在');
      }
      return ok(rows[0]);
    } catch (err) {
      return fail(err instanceof Error ? err.message : '查询详情失败');
    }
  });

  // 投票（点赞/点踩）：单表 + 唯一索引状态机——无记录→插入；同向→删除（取消）；反向→改 type。
  // 计数由查询接口 COUNT 聚合，本表不维护冗余计数
  app.post('/api/contents/:id/vote', async (req, reply) => {
    try {
      const secret = process.env.JWT_SECRET;
      if (!secret) throw new Error('JWT_SECRET 未配置');
      const token = req.cookies['token'];
      if (!token) {
        reply.code(401);
        return fail('请先登录');
      }
      const payload = jwt.verify(token, secret) as { id: number; username: string; role: string };

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('内容不存在');
      }
      const { type } = (req.body ?? {}) as { type?: unknown };
      if (type !== 1 && type !== -1) {
        reply.code(400);
        return fail('无效的投票类型');
      }

      const contents = await pool.query<{ author_id: number | null }>(
        `SELECT author_id FROM contents WHERE id = $1 AND status = 'published'`,
        [id]
      );
      if (contents.rows.length === 0) {
        reply.code(404);
        return fail('内容不存在');
      }
      const authorId = contents.rows[0].author_id;
      if (authorId !== null && Number(authorId) === Number(payload.id)) {
        reply.code(403);
        return fail('不能给自己的内容投票');
      }

      const rateKey = `${payload.id}:${id}`;
      const lastAt = voteLastSuccessAt.get(rateKey);
      if (lastAt !== undefined && Date.now() - lastAt < VOTE_WINDOW_MS) {
        reply.code(429);
        return fail('操作过于频繁，请稍后再试');
      }

      try {
        const existing = await pool.query<{ interaction_type: number }>(
          'SELECT interaction_type FROM user_content_interactions WHERE user_id = $1 AND content_id = $2',
          [payload.id, id]
        );
        let myInteraction: number;
        if (existing.rows.length === 0) {
          await pool.query(
            'INSERT INTO user_content_interactions (user_id, content_id, interaction_type) VALUES ($1, $2, $3)',
            [payload.id, id, type]
          );
          myInteraction = type;
        } else if (Number(existing.rows[0].interaction_type) === type) {
          await pool.query(
            'DELETE FROM user_content_interactions WHERE user_id = $1 AND content_id = $2',
            [payload.id, id]
          );
          myInteraction = 0;
        } else {
          await pool.query(
            'UPDATE user_content_interactions SET interaction_type = $3 WHERE user_id = $1 AND content_id = $2',
            [payload.id, id, type]
          );
          myInteraction = type;
        }
        markVoteSuccess(rateKey);
        return ok({ myInteraction });
      } catch (err) {
        // 并发提交同一 (user_id, content_id) 时唯一索引兜底：明确提示，不抛 500
        if ((err as { code?: string }).code === '23505') {
          reply.code(409);
          return fail('操作重复提交，请稍后再试');
        }
        throw err;
      }
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        reply.code(401);
        return fail('登录已过期，请重新登录');
      }
      return fail(err instanceof Error ? err.message : '投票失败');
    }
  });

  // 互动查询：计数用 COUNT 聚合（不读缓存字段），myInteraction 从同一表按登录用户读取；
  // 接口公开——未登录或 token 无效时 myInteraction=0，不强制登录
  app.get('/api/contents/:id/interactions', async (req, reply) => {
    try {
      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('内容不存在');
      }
      const contents = await pool.query(
        `SELECT 1 FROM contents WHERE id = $1 AND status = 'published'`,
        [id]
      );
      if (contents.rows.length === 0) {
        reply.code(404);
        return fail('内容不存在');
      }

      const counts = await pool.query<{ interaction_type: number; n: number }>(
        `SELECT interaction_type, COUNT(*)::int AS n
           FROM user_content_interactions
          WHERE content_id = $1
          GROUP BY interaction_type`,
        [id]
      );
      let likeCount = 0;
      let dislikeCount = 0;
      for (const row of counts.rows) {
        if (Number(row.interaction_type) === 1) likeCount = row.n;
        else dislikeCount = row.n;
      }

      let myInteraction = 0;
      const token = req.cookies['token'];
      if (token) {
        const secret = process.env.JWT_SECRET;
        if (!secret) throw new Error('JWT_SECRET 未配置');
        try {
          const payload = jwt.verify(token, secret) as { id: number };
          const mine = await pool.query<{ interaction_type: number }>(
            'SELECT interaction_type FROM user_content_interactions WHERE user_id = $1 AND content_id = $2',
            [payload.id, id]
          );
          if (mine.rows.length > 0) myInteraction = Number(mine.rows[0].interaction_type);
        } catch (err) {
          // token 过期/无效视作未登录（查询公开数据无需强制登录）；其余错误照常抛出
          if (!(err instanceof jwt.JsonWebTokenError)) throw err;
        }
      }

      return ok({ likeCount, dislikeCount, myInteraction });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '查询互动数据失败');
    }
  });

  // 用户发帖：需登录，创建后进入待审核状态（pending），通过后才对外可见
  app.post('/api/contents', async (req, reply) => {
    try {
      const secret = process.env.JWT_SECRET;
      if (!secret) throw new Error('JWT_SECRET 未配置');
      const token = req.cookies['token'];
      if (!token) {
        reply.code(401);
        return fail('请先登录');
      }
      const payload = jwt.verify(token, secret) as { id: number; username: string; role: string };

      const { title, body } = (req.body ?? {}) as { title?: unknown; body?: unknown };
      if (typeof title !== 'string' || title.trim().length === 0) {
        return fail('标题不能为空');
      }
      if (typeof body !== 'string' || body.trim().length === 0) {
        return fail('正文不能为空');
      }

      const inserted = await pool.query(
        `INSERT INTO contents (type, title, body, author_id, status)
         VALUES ('post', $1, $2, $3, 'pending') RETURNING id`,
        [title.trim(), body.trim(), payload.id]
      );
      return ok({ id: (inserted.rows[0] as { id: number }).id });
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        reply.code(401);
        return fail('登录已过期，请重新登录');
      }
      return fail(err instanceof Error ? err.message : '发帖失败');
    }
  });
}
