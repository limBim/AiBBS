// 开发库迁移执行器：node --env-file=.env scripts/migrate.js
// 按文件名序号执行 migrations/*.sql，靠 schema_migrations 表跳过已执行（宪法第 17 条：纯 SQL 文件，不引入迁移框架）
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL 未配置（用 node --env-file=.env scripts/migrate.js 启动）');
    process.exit(1);
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())'
    );
    const dir = path.join(__dirname, '..', '..', 'migrations');
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
    for (const file of files) {
      const seen = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file]);
      if (seen.rowCount) {
        console.log('跳过(已执行):', file);
        continue;
      }
      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log('已执行:', file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
    console.log('迁移完成');
  } finally {
    await client.end();
  }
}

main().catch(err => {
  console.error('迁移失败:', err.message);
  process.exit(1);
});
