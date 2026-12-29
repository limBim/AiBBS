import { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { type Pool } from 'pg';
import { ok, fail } from '../response';

interface AdminPayload {
  id: number;
  username: string;
  role: string;
}

/** 从 cookie 校验管理员身份；失败时已写好错误响应并返回 null */
export function getAdmin(req: FastifyRequest, reply: FastifyReply): AdminPayload | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET 未配置');
  const token = req.cookies['token'];
  if (!token) {
    reply.code(401);
    reply.send(fail('请先登录'));
    return null;
  }
  const payload = jwt.verify(token, secret) as AdminPayload;
  if (payload.role !== 'admin') {
    reply.code(403);
    reply.send(fail('需要管理员权限'));
    return null;
  }
  return payload;
}

/** 文章维护状态过滤的白名单 */
const MAINTAIN_STATUSES = ['pending', 'published', 'rejected', 'offline'] as const;

/** 管理员路由：文章维护（列表/下架/恢复/删除）+ 审核通过/拒绝 + 手动录入 */
export function registerAdminRoutes(app: FastifyInstance, pool: Pool): void {
  // 文章维护列表：?status= 按状态过滤（pending/published/rejected/offline），缺省返回全部
  app.get('/api/admin/contents', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const status = (req.query as { status?: string }).status;
      const hasStatus = typeof status === 'string' && (MAINTAIN_STATUSES as readonly string[]).includes(status);
      const { rows } = await pool.query(
        `SELECT c.id, c.type, c.title, c.body, c.status, c.created_at,
                COALESCE(u.username, '(抓取)') AS author_name
           FROM contents c LEFT JOIN users u ON u.id = c.author_id
          ${hasStatus ? 'WHERE c.status = $1' : ''}
          ORDER BY c.created_at DESC
          LIMIT 200`,
        hasStatus ? [status] : []
      );
      return ok({ items: rows });
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        reply.code(401);
        return fail('登录已过期，请重新登录');
      }
      return fail(err instanceof Error ? err.message : '查询文章列表失败');
    }
  });

  // 审核通过：pending → published，同时写入发布时间，内容随即进入信息流
  app.post('/api/admin/contents/:id/approve', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('内容不存在');
      }
      const updated = await pool.query(
        `UPDATE contents SET status = 'published', publish_at = now()
          WHERE id = $1 AND status = 'pending' RETURNING id`,
        [id]
      );
      if (updated.rows.length === 0) {
        reply.code(404);
        return fail('内容不存在或不是待审核状态');
      }
      return ok({ id });
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        reply.code(401);
        return fail('登录已过期，请重新登录');
      }
      return fail(err instanceof Error ? err.message : '审核操作失败');
    }
  });

  // 审核拒绝：pending → rejected，记录拒绝理由
  app.post('/api/admin/contents/:id/reject', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('内容不存在');
      }
      const { reason } = (req.body ?? {}) as { reason?: unknown };
      if (typeof reason !== 'string' || reason.trim().length === 0) {
        return fail('拒绝理由不能为空');
      }
      const updated = await pool.query(
        `UPDATE contents SET status = 'rejected', reject_reason = $2
          WHERE id = $1 AND status = 'pending' RETURNING id`,
        [id, reason.trim()]
      );
      if (updated.rows.length === 0) {
        reply.code(404);
        return fail('内容不存在或不是待审核状态');
      }
      return ok({ id });
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        reply.code(401);
        return fail('登录已过期，请重新登录');
      }
      return fail(err instanceof Error ? err.message : '审核操作失败');
    }
  });

  // 管理员录入新闻/评测：直接发布不经审核（用户帖走 /api/contents 发帖流，禁用此入口）
  app.post('/api/admin/contents', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const { type, title, body, source_url } = (req.body ?? {}) as {
        type?: unknown;
        title?: unknown;
        body?: unknown;
        source_url?: unknown;
      };
      if (type !== 'news' && type !== 'review') {
        return fail('内容类型只能是新闻或评测');
      }
      if (typeof title !== 'string' || title.trim().length === 0) {
        return fail('标题不能为空');
      }
      if (typeof body !== 'string' || body.trim().length === 0) {
        return fail('正文不能为空');
      }
      const sourceUrl =
        typeof source_url === 'string' && source_url.trim().length > 0 ? source_url.trim() : null;

      const inserted = await pool.query(
        `INSERT INTO contents (type, title, body, author_id, source_url, status, publish_at)
         VALUES ($1, $2, $3, $4, $5, 'published', now()) RETURNING id`,
        [type, title.trim(), body.trim(), admin.id, sourceUrl]
      );
      return ok({ id: (inserted.rows[0] as { id: number }).id });
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        reply.code(401);
        return fail('登录已过期，请重新登录');
      }
      return fail(err instanceof Error ? err.message : '录入失败');
    }
  });

  // 下架：published → offline，从信息流消失，可恢复
  app.post('/api/admin/contents/:id/offline', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('内容不存在');
      }
      const updated = await pool.query(
        `UPDATE contents SET status = 'offline'
          WHERE id = $1 AND status = 'published' RETURNING id`,
        [id]
      );
      if (updated.rows.length === 0) {
        reply.code(404);
        return fail('内容不存在或不是已发布状态');
      }
      return ok({ id });
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        reply.code(401);
        return fail('登录已过期，请重新登录');
      }
      return fail(err instanceof Error ? err.message : '下架操作失败');
    }
  });

  // 恢复上架：offline → published，回到信息流（保留原发布时间）
  app.post('/api/admin/contents/:id/restore', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('内容不存在');
      }
      const updated = await pool.query(
        `UPDATE contents SET status = 'published'
          WHERE id = $1 AND status = 'offline' RETURNING id`,
        [id]
      );
      if (updated.rows.length === 0) {
        reply.code(404);
        return fail('内容不存在或不是下架状态');
      }
      return ok({ id });
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        reply.code(401);
        return fail('登录已过期，请重新登录');
      }
      return fail(err instanceof Error ? err.message : '恢复操作失败');
    }
  });

  // 删除：永久删除文章及其全部评论（事务保证两表一致）
  app.delete('/api/admin/contents/:id', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('内容不存在');
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM comments WHERE content_id = $1', [id]);
        const deleted = await client.query(
          'DELETE FROM contents WHERE id = $1 RETURNING id',
          [id]
        );
        if (deleted.rows.length === 0) {
          await client.query('ROLLBACK');
          reply.code(404);
          return fail('内容不存在');
        }
        await client.query('COMMIT');
      } finally {
        client.release();
      }
      return ok({ id });
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        reply.code(401);
        return fail('登录已过期，请重新登录');
      }
      return fail(err instanceof Error ? err.message : '删除操作失败');
    }
  });
}
