/** 定时抓取设置：存 app_settings 键值表（迁移 011），后台修改保存即生效 */
import { type Pool } from 'pg';

export const CRAWL_INTERVAL_KEY = 'crawl_interval_minutes';
/** 行缺失时的兜底默认间隔 */
export const DEFAULT_CRAWL_INTERVAL_MINUTES = 30;

/** 读取定时抓取间隔（分钟）；行缺失回退默认值 */
export async function getCrawlIntervalMinutes(pool: Pool): Promise<number> {
  const { rows } = await pool.query<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = $1',
    [CRAWL_INTERVAL_KEY]
  );
  const parsed = Number(rows[0]?.value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_CRAWL_INTERVAL_MINUTES;
}

/** 写入定时抓取间隔（分钟） */
export async function setCrawlIntervalMinutes(pool: Pool, minutes: number): Promise<void> {
  await pool.query(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [CRAWL_INTERVAL_KEY, String(minutes)]
  );
}
