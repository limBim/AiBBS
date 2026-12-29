import { type FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { type Pool } from 'pg';
import { ok, fail } from '../response';
import { getAdmin } from './admin';

/** 用户角色的合法值（宪法第 21 条：只有普通用户和管理员两种） */
const USER_ROLES = ['user', 'admin'] as const;

/** 用户管理路由：列表 / 创建账号 / 角色切换 / 重置密码 / 删除（全部仅管理员） */
export function registerUserRoutes(app: FastifyInstance, pool: Pool): void {
  // 用户列表：含发帖数（contents 表 author_id 计数）
  app.get('/api/admin/users', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const { rows } = await pool.query(
        `SELECT u.id, u.username, u.role, u.created_at,
                COUNT(c.id)::INT AS post_count
           FROM users u
           LEFT JOIN contents c ON c.author_id = u.id
          GROUP BY u.id
          ORDER BY u.created_at ASC`
      );
      return ok({ items: rows });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '查询用户列表失败');
    }
  });

  // 管理员创建账号：指定用户名/密码/角色，密码校验规则与自助注册一致
  app.post('/api/admin/users', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const { username, password, role } = (req.body ?? {}) as {
        username?: unknown;
        password?: unknown;
        role?: unknown;
      };
      if (typeof username !== 'string' || username.trim().length === 0) {
        return fail('用户名不能为空');
      }
      if (typeof password !== 'string' || password.length < 6) {
        return fail('密码至少 6 位');
      }
      const finalRole = role === 'admin' ? 'admin' : 'user';

      const hash = await bcrypt.hash(password, 10);
      try {
        await pool.query(
          'INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3)',
          [username.trim(), hash, finalRole]
        );
        return ok(null);
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === '23505') return fail('用户名已存在');
        throw err;
      }
    } catch (err) {
      return fail(err instanceof Error ? err.message : '创建账号失败');
    }
  });

  // 角色切换：不能变更自己（防止自我降级后系统无人管理）
  app.patch('/api/admin/users/:id/role', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('用户不存在');
      }
      if (Number(admin.id) === id) {
        return fail('不能变更自己的角色');
      }
      const { role } = (req.body ?? {}) as { role?: unknown };
      if (typeof role !== 'string' || !(USER_ROLES as readonly string[]).includes(role)) {
        return fail('角色只能是 user 或 admin');
      }
      const updated = await pool.query(
        'UPDATE users SET role = $2 WHERE id = $1 RETURNING id',
        [id, role]
      );
      if (updated.rows.length === 0) {
        reply.code(404);
        return fail('用户不存在');
      }
      return ok({ id });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '角色切换失败');
    }
  });

  // 重置密码：管理员为用户设置新密码
  app.post('/api/admin/users/:id/reset-password', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('用户不存在');
      }
      const { password } = (req.body ?? {}) as { password?: unknown };
      if (typeof password !== 'string' || password.length < 6) {
        return fail('密码至少 6 位');
      }
      const hash = await bcrypt.hash(password, 10);
      const updated = await pool.query(
        'UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING id',
        [id, hash]
      );
      if (updated.rows.length === 0) {
        reply.code(404);
        return fail('用户不存在');
      }
      return ok({ id });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '重置密码失败');
    }
  });

  // 删除用户：其发布的帖子（及帖子下的全部评论）、其发表的评论一并删除（事务保证一致）
  app.delete('/api/admin/users/:id', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('用户不存在');
      }
      if (Number(admin.id) === id) {
        return fail('不能删除自己');
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // 该用户帖子下的全部评论（含他人评论，随内容删除）
        await client.query(
          'DELETE FROM comments WHERE content_id IN (SELECT id FROM contents WHERE author_id = $1)',
          [id]
        );
        // 该用户自己在别处发表的评论
        await client.query('DELETE FROM comments WHERE user_id = $1', [id]);
        const deleted = await client.query(
          'DELETE FROM contents WHERE author_id = $1 RETURNING id',
          [id]
        );
        const userDeleted = await client.query('DELETE FROM users WHERE id = $1 RETURNING id', [id]);
        if (userDeleted.rows.length === 0) {
          await client.query('ROLLBACK');
          reply.code(404);
          return fail('用户不存在');
        }
        await client.query('COMMIT');
        return ok({ id, deleted_contents: deleted.rowCount ?? 0 });
      } finally {
        client.release();
      }
    } catch (err) {
      return fail(err instanceof Error ? err.message : '删除用户失败');
    }
  });
}
