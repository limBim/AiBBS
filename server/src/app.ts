import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { type Pool } from 'pg';
import { registerContentsRoutes } from './routes/contents';
import { registerCommentRoutes } from './routes/comments';
import { registerAuthRoutes } from './routes/auth';
import { registerAdminRoutes } from './routes/admin';
import { registerSourceRoutes } from './routes/sources';
import { registerCrawlerRoutes } from './routes/crawler';
import { registerUserRoutes } from './routes/users';
import { fetchArticlesFromSource } from './crawler/sources';
import {
  type FetcherFor,
  type DetailFetcher,
  defaultDetailFetcherFor,
} from './crawler/ingest';
import type { CrawlSource } from './crawler/sources';

export interface BuildAppOptions {
  /** 由调用方注入连接池：测试传测试库，生产传开发库 */
  pool: Pool;
  /** 按源配置抓取的函数：生产默认按源类型分派，测试注入 fake */
  fetcherFor?: FetcherFor;
  /** 按源决定详情补抓的函数：生产默认 RSS/HTML 补抓，测试注入空实现隔离网络 */
  detailFetcherFor?: (source: CrawlSource) => DetailFetcher | undefined;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cookie);
  registerContentsRoutes(app, options.pool);
  registerCommentRoutes(app, options.pool);
  registerAuthRoutes(app, options.pool);
  registerAdminRoutes(app, options.pool);
  registerSourceRoutes(app, options.pool);
  registerCrawlerRoutes(
    app,
    options.pool,
    options.fetcherFor ?? fetchArticlesFromSource,
    options.detailFetcherFor ?? defaultDetailFetcherFor
  );
  registerUserRoutes(app, options.pool);
  return app;
}
