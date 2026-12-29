import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

let pool: Pool | null = null;

/** 读取 server/.env，把环境变量注入 process.env（不覆盖已有值） */
function loadTestEnv(): void {
  const raw = readFileSync(join(__dirname, '..', '..', '.env'), 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
  // 测试绝不真实调用 LLM 打分（判定有随机性且拖慢测试）：清掉 key 让 env 打分器不生效，
  // 打分行为由管线测试中注入的 fake scorer 覆盖
  delete process.env.LLM_API_KEY;
}

/** 测试专用连接池：始终连 TEST_DATABASE_URL，绝不碰开发库 */
export function getTestPool(): Pool {
  if (!pool) {
    loadTestEnv();
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error('TEST_DATABASE_URL 未配置');
    pool = new Pool({ connectionString: url });
  }
  return pool;
}

/** 按文件名序号执行 migrations/ 下全部 SQL，已执行的靠 schema_migrations 跳过 */
export async function applyMigrations(): Promise<void> {
  const db = getTestPool();
  await db.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())'
  );
  const dir = join(__dirname, '..', '..', '..', 'migrations');
  const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) {
    const seen = await db.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file]);
    if (seen.rowCount) continue;
    await db.query(readFileSync(join(dir, file), 'utf8'));
    await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
  }
}

/** 清空业务表，保证测试互相隔离 */
export async function truncateAll(): Promise<void> {
  await getTestPool().query(
    'TRUNCATE user_content_interactions, comments, contents, users, crawl_history RESTART IDENTITY CASCADE'
  );
  // app_settings 恢复默认（清空行，读取时回退默认值 30）
  await getTestPool().query('DELETE FROM app_settings');
}
