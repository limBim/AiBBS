import { type FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { type Pool } from 'pg';
import { ok, fail } from '../response';

/** 认证相关路由：注册 + 登录 + 退出 */
export function registerAuthRoutes(app: FastifyInstance, pool: Pool): void {
  // 注册：用户名唯一，密码 bcrypt 哈希入库
  app.post('/api/auth/register', async req => {
    try {
      const { username, password } = (req.body ?? {}) as { username?: unknown; password?: unknown };
      if (typeof username !== 'string' || username.trim().length === 0) {
        return fail('用户名不能为空');
      }
      if (typeof password !== 'string' || password.length < 6) {
        return fail('密码至少 6 位');
      }
      const hash = await bcrypt.hash(password, 10);
      try {
        await pool.query('INSERT INTO users (username, password_hash) VALUES ($1, $2)', [
          username.trim(),
          hash,
        ]);
        return ok(null);
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === '23505') return fail('用户名已存在');
        throw err;
      }
    } catch (err) {
      return fail(err instanceof Error ? err.message : '注册失败');
    }
  });

  // 登录：校验通过后签发 JWT（httpOnly cookie，7 天有效）
  app.post('/api/auth/login', async (req, reply) => {
    try {
      const { username, password } = (req.body ?? {}) as { username?: unknown; password?: unknown };
      if (typeof username !== 'string' || typeof password !== 'string') {
        return fail('用户名或密码错误');
      }
      const { rows } = await pool.query(
        'SELECT id, username, role, password_hash FROM users WHERE username = $1',
        [username]
      );
      const user = rows[0] as
        | { id: number; username: string; role: string; password_hash: string }
        | undefined;
      if (!user || !(await bcrypt.compare(password, user.password_hash))) {
        return fail('用户名或密码错误');
      }
      const secret = process.env.JWT_SECRET;
      if (!secret) throw new Error('JWT_SECRET 未配置');
      const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, secret, {
        expiresIn: '7d',
      });
      reply.setCookie('token', token, { httpOnly: true, path: '/', sameSite: 'lax' });
      return ok({ id: user.id, username: user.username, role: user.role });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '登录失败');
    }
  });

  // 退出：清除登录 cookie（GET 避免无 body 的 POST 触发 415；未登录时调用也幂等返回成功）
  app.get('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie('token', { httpOnly: true, path: '/', sameSite: 'lax' });
    return ok(null);
  });

  // 当前用户：校验 cookie 中的 JWT，未登录或 token 无效时返回 null
  app.get('/api/auth/me', async req => {
    try {
      const secret = process.env.JWT_SECRET;
      if (!secret) throw new Error('JWT_SECRET 未配置');
      const token = req.cookies['token'];
      if (!token) return ok(null);
      const payload = jwt.verify(token, secret) as { id: number; username: string; role: string };
      return ok({ id: payload.id, username: payload.username, role: payload.role });
    } catch {
      return ok(null);
    }
  });
}
