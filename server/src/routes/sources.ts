import { type FastifyInstance } from 'fastify';
import { type Pool } from 'pg';
import { ok, fail } from '../response';
import { getAdmin } from './admin';

const SOURCE_TYPES = ['hn_algolia', 'rss', 'html'] as const;

/** 抓取源管理路由：源列表/新增/修改/删除 */
export function registerSourceRoutes(app: FastifyInstance, pool: Pool): void {
  // 源列表
  app.get('/api/admin/crawl-sources', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const { rows } = await pool.query(
        `SELECT id, name, type, url, limit_count, enabled, created_at
           FROM crawl_sources ORDER BY id ASC`
      );
      return ok({ items: rows });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '查询抓取源失败');
    }
  });

  // 新增源
  app.post('/api/admin/crawl-sources', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const { name, type, url, limit_count } = (req.body ?? {}) as {
        name?: unknown;
        type?: unknown;
        url?: unknown;
        limit_count?: unknown;
      };
      if (typeof name !== 'string' || name.trim().length === 0) {
        return fail('源名称不能为空');
      }
      if (typeof type !== 'string' || !(SOURCE_TYPES as readonly string[]).includes(type)) {
        return fail('源类型只能是 hn_algolia 或 rss');
      }
      if (typeof url !== 'string' || url.trim().length === 0) {
        return fail('源地址不能为空');
      }
      const limit =
        limit_count === undefined || limit_count === null
          ? 10
          : Number(limit_count);
      if (!Number.isInteger(limit) || limit <= 0) {
        return fail('抓取条数必须为正整数');
      }

      const inserted = await pool.query(
        `INSERT INTO crawl_sources (name, type, url, limit_count)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [name.trim(), type, url.trim(), limit]
      );
      return ok({ id: (inserted.rows[0] as { id: number }).id });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '新增抓取源失败');
    }
  });

  // 修改源（启用状态/条数/名称/地址）
  app.patch('/api/admin/crawl-sources/:id', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('源不存在');
      }
      const { enabled, limit_count } = (req.body ?? {}) as {
        enabled?: unknown;
        limit_count?: unknown;
      };
      if (enabled !== undefined && typeof enabled !== 'boolean') {
        return fail('enabled 必须为布尔值');
      }
      if (limit_count !== undefined) {
        const n = Number(limit_count);
        if (!Number.isInteger(n) || n <= 0) {
          return fail('抓取条数必须为正整数');
        }
      }

      const updated = await pool.query(
        `UPDATE crawl_sources SET
           enabled = COALESCE($2, enabled),
           limit_count = COALESCE($3, limit_count)
         WHERE id = $1 RETURNING id`,
        [id, enabled ?? null, limit_count ?? null]
      );
      if (updated.rows.length === 0) {
        reply.code(404);
        return fail('源不存在');
      }
      return ok({ id });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '修改抓取源失败');
    }
  });

  // 删除源
  app.delete('/api/admin/crawl-sources/:id', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const id = Number((req.params as { id: string }).id);
      if (!Number.isInteger(id)) {
        reply.code(404);
        return fail('源不存在');
      }
      const deleted = await pool.query(
        'DELETE FROM crawl_sources WHERE id = $1 RETURNING id',
        [id]
      );
      if (deleted.rows.length === 0) {
        reply.code(404);
        return fail('源不存在');
      }
      return ok({ id });
    } catch (err) {
      return fail(err instanceof Error ? err.message : '删除抓取源失败');
    }
  });
}
