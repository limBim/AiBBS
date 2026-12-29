// 一次性维护脚本：为存量新闻补抓原文页全文、封面与正文图片
// 可重复执行：已有封面且已有正文图片（含空数组）的跳过
const { Pool } = require('pg');
const { fetchArticleDetail } = require('../dist/crawler/enrich.js');

// 读取 server/.env
require('fs')
  .readFileSync(require('path').join(__dirname, '..', '.env'), 'utf8')
  .split(/\r?\n/)
  .forEach(line => {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  });

const CONCURRENCY = 3;

// 可选参数 --url-contains=xxx：强制重抓 source_url 含指定串的条目（忽略已有封面）
const urlFilter = process.argv.find(a => a.startsWith('--url-contains='));
const urlKeyword = urlFilter ? urlFilter.split('=')[1] : null;

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const { rows } = await pool.query(
    `SELECT id, title, body, source_url FROM contents
      WHERE type = 'news' AND source_url IS NOT NULL
        AND (cover_url IS NULL OR body_images IS NULL
          OR cover_url LIKE '%images/v2/t.png%'
          OR body_images::text LIKE '%images/v2/t.png%'
          OR source_url LIKE '%bestblogs.dev/article/%' OR ($1::text IS NOT NULL AND source_url LIKE '%' || $1 || '%'))
      ORDER BY id ASC`,
    [urlKeyword]
  );
  console.log(`待回填 ${rows.length} 条${urlKeyword ? `（强制重抓含 ${urlKeyword} 的条目）` : ''}`);
  let updated = 0;
  let failed = 0;
  let index = 0;

  async function worker() {
    while (index < rows.length) {
      const row = rows[index++];
      try {
        const detail = await fetchArticleDetail(row.source_url);
        // 存量重抓信任新提取（已带容器定位+降噪），仅拒绝空正文；不适用「更长才替换」守卫——
        // 降噪正文天然比旧噪音正文短，旧守卫会挡住修正
        const body = detail.body.length > 0 ? detail.body : row.body;
        // 正文图片：新正文提取成功才落库（para 序号与新正文对齐）；提取失败写空数组标记已处理，避免反复重抓
        const images = detail.body.length > 0 ? detail.bodyImages : [];
        // 封面优先正文第一张图（og:image 常误取站点 logo），无正文图回退 og:image
        const cover = images.length > 0 ? images[0].url : detail.coverUrl;
        await pool.query(
          'UPDATE contents SET body = $1, cover_url = $2, body_images = $3 WHERE id = $4',
          [body, cover, JSON.stringify(images), row.id]
        );
        updated++;
        console.log(`[${updated + failed}/${rows.length}] OK ${row.title.slice(0, 30)} cover=${cover ? '有' : '无'} imgs=${images.length} body=${body.length}字`);
      } catch (err) {
        failed++;
        console.error(`[${updated + failed}/${rows.length}] 失败（保留摘要）${row.source_url}: ${err.message}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log(`回填完成：成功 ${updated}，失败 ${failed}`);
  await pool.end();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
