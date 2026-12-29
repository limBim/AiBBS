import { Pool } from 'pg';
import { buildApp } from './app';
import { runCrawl, saveCrawlHistory } from './crawler/ingest';
import { getCrawlIntervalMinutes } from './crawler/settings';
import type { CrawlSource } from './crawler/sources';

/** 调度心跳周期：每 60s 比对一次「距上次定时抓取是否达到当前设置间隔」 */
const SCHEDULER_TICK_MS = 60 * 1000;

/** 定时抓取全部启用源：失败只记日志，不能让服务进程退出 */
async function runScheduledCrawl(pool: Pool): Promise<void> {
  const startedAt = new Date();
  try {
    const { rows } = await pool.query(
      `SELECT id, name, type, url, limit_count, enabled, backup_of_id
         FROM crawl_sources WHERE enabled = true ORDER BY id ASC`
    );
    const results = await runCrawl(pool, rows as CrawlSource[]);
    for (const r of results) {
      const summary = `定时抓取[${r.source}]: 抓取 ${r.fetched}，新入库 ${r.inserted}，跳过重复 ${r.skipped}`;
      if (r.error) {
        console.error(`${summary}（失败: ${r.error}）`);
      } else {
        console.log(summary);
      }
    }
    const elapsedSeconds = Number(((Date.now() - startedAt.getTime()) / 1000).toFixed(1));
    try {
      await saveCrawlHistory(pool, startedAt, elapsedSeconds, results);
    } catch (err) {
      // 历史入库失败只记日志，不影响定时任务继续运行
      console.error('抓取历史入库失败:', err instanceof Error ? err.message : err);
    }
  } catch (err) {
    console.error('定时抓取失败:', err instanceof Error ? err.message : err);
  }
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL 未配置（用 node --env-file=.env 启动）');
  }
  const pool = new Pool({ connectionString });
  const app = await buildApp({ pool });
  const port = Number(process.env.PORT ?? 3000);
  try {
    await app.listen({ port, host: '127.0.0.1' });
    console.log(`API 服务已启动: http://127.0.0.1:${port}`);
  } catch (err) {
    console.error('启动失败:', err);
    process.exit(1);
  }
  // 启动即抓一轮，之后每 60s 心跳比对：距上次定时抓取 ≥ 当前设置间隔（app_settings 表）才触发
  // 间隔改自后台设置卡片，保存即生效（每 tick 现读 DB），重启后依旧持久
  let lastScheduledRunAt = Date.now();
  void runScheduledCrawl(pool);
  setInterval(() => {
    void (async () => {
      try {
        const intervalMinutes = await getCrawlIntervalMinutes(pool);
        if (Date.now() - lastScheduledRunAt >= intervalMinutes * 60 * 1000) {
          lastScheduledRunAt = Date.now();
          await runScheduledCrawl(pool);
        }
      } catch (err) {
        console.error('调度心跳失败:', err instanceof Error ? err.message : err);
      }
    })();
  }, SCHEDULER_TICK_MS);
}

void main();
