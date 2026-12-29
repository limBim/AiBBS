import { type FastifyInstance } from 'fastify';
import jwt from 'jsonwebtoken';
import { type Pool } from 'pg';
import { ok, fail } from '../response';

interface CommentRow {
  id: number;
  body: string;
  user_id: number;
  username: string;
  parent_id: number | null;
  root_id: number | null;
  created_at: Date;
}

/** 评论相关路由：楼中楼列表 + 发评论 */
export function registerCommentRoutes(app: FastifyInstance, pool: Pool): void {
  // 评论列表：楼中楼两层结构，一级评论按时间正序，回复挂在所属一级评论下
  app.get('/api/contents/:id/comments', async (req, reply) => {
    try {
      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('内容不存在');
      }
      const content = await pool.query(
        'SELECT id FROM contents WHERE id = $1 AND status = $2',
        [id, 'published']
      );
      if (content.rows.length === 0) {
        reply.code(404);
        return fail('内容不存在');
      }
      const { rows } = await pool.query<CommentRow>(
        `SELECT c.id, c.body, c.user_id, u.username, c.parent_id, c.root_id, c.created_at
           FROM comments c JOIN users u ON u.id = c.user_id
          WHERE c.content_id = $1
          ORDER BY c.created_at ASC`,
        [id]
      );
      const items = rows
        .filter(row => row.parent_id === null)
        .map(root => ({
          ...root,
          replies: rows.filter(row => row.root_id === root.id),
        }))
        .reverse(); // SQL 按时间正序取回；一级评论反转实现最新在前，楼层内回复保持正序
      return ok({ items });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '查询评论失败');
    }
  });

  // 发评论：需登录，内容必须已发布；带 parent_id 时挂到所属一级评论楼层
  app.post('/api/contents/:id/comments', async (req, reply) => {
    try {
      const secret = process.env.JWT_SECRET;
      if (!secret) throw new Error('JWT_SECRET 未配置');
      const token = req.cookies['token'];
      if (!token) {
        reply.code(401);
        return fail('请先登录');
      }
      const payload = jwt.verify(token, secret) as { id: number; username: string; role: string };

      const contentId = Number((req.params as { id: string }).id);
      const { body: text, parent_id: parentId } = (req.body ?? {}) as {
        body?: unknown;
        parent_id?: unknown;
      };
      if (typeof text !== 'string' || text.trim().length === 0) {
        return fail('评论内容不能为空');
      }
      const content = await pool.query(
        'SELECT id FROM contents WHERE id = $1 AND status = $2',
        [contentId, 'published']
      );
      if (content.rows.length === 0) {
        reply.code(404);
        return fail('内容不存在');
      }

      let rootId: number | null = null;
      let resolvedParentId: number | null = null;
      if (parentId !== undefined && parentId !== null) {
        if (!Number.isInteger(parentId)) return fail('父评论不合法');
        const { rows } = await pool.query(
          'SELECT id, parent_id, root_id, content_id FROM comments WHERE id = $1',
          [parentId]
        );
        const parent = rows[0] as
          | { id: number; parent_id: number | null; root_id: number | null; content_id: number }
          | undefined;
        if (!parent || Number(parent.content_id) !== contentId) {
          reply.code(404);
          return fail('父评论不存在');
        }
        resolvedParentId = parent.id;
        rootId = parent.parent_id === null ? parent.id : parent.root_id;
      }

      const inserted = await pool.query(
        'INSERT INTO comments (content_id, parent_id, root_id, user_id, body) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [contentId, resolvedParentId, rootId, payload.id, text.trim()]
      );
      return ok({ id: (inserted.rows[0] as { id: number }).id });
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        reply.code(401);
        return fail('登录已过期，请重新登录');
      }
      return fail(err instanceof Error ? err.message : '发表评论失败');
    }
  });
}
