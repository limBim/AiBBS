// 开发库演示数据种子：node --env-file=.env scripts/seed.js
// 幂等：清空业务表后重插（只用于开发库，测试库数据由测试自行构造）
const { Client } = require('pg');
const bcrypt = require('bcryptjs');

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL 未配置');
    process.exit(1);
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('TRUNCATE comments, contents, users RESTART IDENTITY CASCADE');
    await client.query(
      'INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3), ($4, $5, $6)',
      [
        'admin',
        await bcrypt.hash('admin123456', 10),
        'admin',
        'alice',
        await bcrypt.hash('alice123456', 10),
        'user',
      ]
    );
    await client.query(`
      INSERT INTO contents (type, title, body, author_id, status, publish_at, source_url) VALUES
        ('news',   'OpenAI 发布 GPT-5，推理能力大幅提升',
         'OpenAI 今日正式发布 GPT-5。官方基准测试显示其在数学推理与代码生成上领先上一代约 40%，上下文窗口扩展至 1M tokens。业内普遍关注其 Agent 能力对工作流的实际影响。',
         1, 'published', now() - interval '1 hour', 'https://example.com/gpt5-launch'),
        ('review', 'GPT-5 首发实测：六大场景横评',
         '我们第一时间拿到了 GPT-5 的访问权限，跑了代码生成、长文档摘要、数学证明、多语种翻译、Agent 工具调用与创意写作六个场景的横评，并与上一代及主流竞品对比。结论：推理类任务提升显著，创意类提升有限。',
         1, 'published', now() - interval '3 hours', NULL),
        ('news',   'Anthropic 宣布 Claude 企业版降价 30%',
         'Anthropic 今日宣布对企业客户下调 Claude 系列 API 价格，平均降幅 30%，同时延长输入缓存有效期。分析认为此举意在争夺企业 Agent 市场份额。',
         1, 'published', now() - interval '5 hours', 'https://example.com/claude-price'),
        ('post',   '聊聊你最近用 AI 干的最实用的一件事',
         '我先来：上周用 GPT-5 把家里十年的旧照片按人物自动归类打标签，花了 40 分钟，效果惊人。你们呢？欢迎回帖分享。',
         2, 'published', now() - interval '8 hours', NULL)
    `);
    await client.query(`
      INSERT INTO comments (content_id, parent_id, root_id, user_id, body, created_at) VALUES
        (1, NULL, NULL, 2, '上下文窗口 1M 终于跟上了，等一个实测', now() - interval '40 minutes'),
        (1, 1,    1,    1, '首发实测已经出了，见信息流第二条', now() - interval '30 minutes'),
        (1, NULL, NULL, 1, '价格策略没提，估计不会便宜', now() - interval '20 minutes'),
        (4, NULL, NULL, 1, '我用它把会议纪要自动转成周报，每周省两小时', now() - interval '6 hours')
    `);
    console.log('种子数据完成：2 用户 / 4 内容 / 4 评论');
  } finally {
    await client.end();
  }
}

main().catch(err => {
  console.error('种子失败:', err.message);
  process.exit(1);
});
