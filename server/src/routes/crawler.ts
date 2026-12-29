import { type FastifyInstance } from 'fastify';
import { type Pool } from 'pg';
import { ok, fail } from '../response';
import { getAdmin } from './admin';
import {
  runCrawl,
  saveCrawlHistory,
  defaultDetailFetcherFor,
  type FetcherFor,
  type DetailFetcher,
} from '../crawler/ingest';
import { fetchArticlesFromSource, type CrawlSource } from '../crawler/sources';
import { getCrawlIntervalMinutes, setCrawlIntervalMinutes } from '../crawler/settings';

/** 定时间隔合法范围：5 分钟 ~ 24 小时 */
const INTERVAL_MIN = 5;
const INTERVAL_MAX = 1440;

/** 爬虫路由：管理员手动触发抓取与查询抓取历史（定时任务在 index.ts 组装层） */
export function registerCrawlerRoutes(
  app: FastifyInstance,
  pool: Pool,
  fetcherFor: FetcherFor = fetchArticlesFromSource,
  detailFetcherFor: (source: CrawlSource) => DetailFetcher | undefined = defaultDetailFetcherFor
): void {
  app.post('/api/admin/crawler/run', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const { rows } = await pool.query(
        `SELECT id, name, type, url, limit_count, enabled, backup_of_id
           FROM crawl_sources WHERE enabled = true ORDER BY id ASC`
      );
      const startedAt = new Date();
      const results = await runCrawl(pool, rows as CrawlSource[], fetcherFor, detailFetcherFor);
      const elapsedSeconds = Number(((Date.now() - startedAt.getTime()) / 1000).toFixed(1));
      try {
        await saveCrawlHistory(pool, startedAt, elapsedSeconds, results);
      } catch (err) {
        // 历史入库失败不影响本轮抓取结果返回，但要留痕排查
        console.error('抓取历史入库失败:', err instanceof Error ? err.message : err);
      }
      return ok({ results });
    } catch (err) {
      return fail(
        `抓取失败：${err instanceof Error ? err.message : '未知错误'}`
      );
    }
  });

  app.get('/api/admin/crawler/settings', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      return ok({ interval_minutes: await getCrawlIntervalMinutes(pool) });
    } catch (err) {
      return fail(
        `读取定时设置失败：${err instanceof Error ? err.message : '未知错误'}`
      );
    }
  });

  app.put('/api/admin/crawler/settings', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const body = req.body as { interval_minutes?: unknown };
      const minutes = Number(body?.interval_minutes);
      if (!Number.isInteger(minutes) || minutes < INTERVAL_MIN || minutes > INTERVAL_MAX) {
        reply.code(400);
        return fail(`定时间隔须为 ${INTERVAL_MIN}~${INTERVAL_MAX} 之间的整数分钟`);
      }
      await setCrawlIntervalMinutes(pool, minutes);
      return ok({ interval_minutes: minutes });
    } catch (err) {
      return fail(
        `保存定时设置失败：${err instanceof Error ? err.message : '未知错误'}`
      );
    }
  });

  app.get('/api/admin/crawler/history', async (req, reply) => {
    try {
      const admin = getAdmin(req, reply);
      if (!admin) return;

      const query = req.query as { limit?: string };
      const parsed = Number(query.limit);
      const limit = Number.isInteger(parsed) && parsed > 0 && parsed <= 50 ? parsed : 10;
      const { rows } = await pool.query(
        `SELECT id, started_at, elapsed_seconds, results
           FROM crawl_history ORDER BY started_at DESC LIMIT $1`,
        [limit]
      );
      return ok({ items: rows });
    } catch (err) {
      return fail(
        `查询抓取历史失败：${err instanceof Error ? err.message : '未知错误'}`
      );
    }
  });
}
