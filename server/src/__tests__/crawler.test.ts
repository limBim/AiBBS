import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Pool } from 'pg';
import { applyMigrations, getTestPool, truncateAll } from './helpers';

// 文件级钩子：连接池全文件共享，只建一次、只关一次
beforeAll(async () => {
  await applyMigrations();
});

beforeEach(async () => {
  await truncateAll();
});

afterAll(async () => {
  await (getTestPool() as Pool).end();
});

interface RawArticle {
  title: string;
  body: string;
  source_url: string;
}

describe('AI 相关筛选 filterAiArticles', () => {
  it('保留标题命中 AI 关键词的文章', async () => {
    const { filterAiArticles } = await import('../crawler/filter');
    const kept = filterAiArticles([
      { title: 'OpenAI 发布新模型', body: '', source_url: 'https://a.com/1' },
    ]);
    expect(kept).toHaveLength(1);
  });

  it('正文命中关键词但标题未命中时保留', async () => {
    const { filterAiArticles } = await import('../crawler/filter');
    const kept = filterAiArticles([
      { title: '本周科技圈大事记', body: '其中重点讨论了大模型的落地进展', source_url: 'https://a.com/2' },
    ]);
    expect(kept).toHaveLength(1);
  });

  it('标题正文均未命中关键词的文章被过滤', async () => {
    const { filterAiArticles } = await import('../crawler/filter');
    const kept = filterAiArticles([
      { title: '周末去哪里爬山', body: '推荐三条经典路线', source_url: 'https://a.com/3' },
    ]);
    expect(kept).toHaveLength(0);
  });

  it('英文关键词匹配不区分大小写', async () => {
    const { filterAiArticles } = await import('../crawler/filter');
    const kept = filterAiArticles([
      { title: 'gpt-5 benchmark results', body: '', source_url: 'https://a.com/4' },
    ]);
    expect(kept).toHaveLength(1);
  });

  it('AI 作为英文单词边界匹配，不误伤包含 ai 字母的普通单词', async () => {
    const { filterAiArticles } = await import('../crawler/filter');
    const kept = filterAiArticles([
      { title: 'How to maintain a healthy diet', body: 'plain food', source_url: 'https://a.com/5' },
      { title: 'AI weekly roundup', body: '', source_url: 'https://a.com/6' },
    ]);
    expect(kept.map(a => a.source_url)).toEqual(['https://a.com/6']);
  });

  it('摘要仅含裸 AI 字样而标题未命中时被过滤（正文深处的营销话术不可信）', async () => {
    const { filterAiArticles } = await import('../crawler/filter');
    const kept = filterAiArticles([
      { title: '高盛警告明年消费电子涨价', body: '受 AI 数据中心扩产影响，硬件价格持续上涨', source_url: 'https://a.com/7' },
    ]);
    expect(kept).toHaveLength(0);
  });

  it('摘要命中强关键词（大模型等）而标题未命中时保留', async () => {
    const { filterAiArticles } = await import('../crawler/filter');
    const kept = filterAiArticles([
      { title: '曝字节跳动 Seed 基础研究负责人将离职', body: '其曾主导大模型基础研究，师从深度学习名家', source_url: 'https://a.com/8' },
    ]);
    expect(kept).toHaveLength(1);
  });

  it('标题命中新增关键词（超级智能）的文章保留', async () => {
    const { filterAiArticles } = await import('../crawler/filter');
    const kept = filterAiArticles([
      { title: '孙正义预测：超级智能产业规模将增长 50 倍', body: '', source_url: 'https://a.com/9' },
    ]);
    expect(kept).toHaveLength(1);
  });
});

describe('垃圾内容过滤 filterJunkArticles', () => {
  it('标题党词表命中的文章被过滤', async () => {
    const { filterJunkArticles } = await import('../crawler/filter');
    const kept = filterJunkArticles([
      { title: '震惊！AI 巨头竟然做出这种决定', body: 'x', source_url: 'https://j.com/1' },
    ]);
    expect(kept).toHaveLength(0);
  });

  it('促销导购类文章即使含 AI 关键词也被过滤', async () => {
    const { filterJunkArticles } = await import('../crawler/filter');
    const kept = filterJunkArticles([
      { title: '影驰 AI 主机开售：售价 39999 元，搭载锐龙 AI Max+ 395', body: 'x', source_url: 'https://j.com/2' },
    ]);
    expect(kept).toHaveLength(0);
  });

  it('低信息量条目（标题过短且无摘要）被过滤', async () => {
    const { filterJunkArticles } = await import('../crawler/filter');
    const kept = filterJunkArticles([
      { title: '快看', body: '', source_url: 'https://j.com/3' },
    ]);
    expect(kept).toHaveLength(0);
  });

  it('正常 AI 资讯不受垃圾过滤影响', async () => {
    const { filterJunkArticles } = await import('../crawler/filter');
    const kept = filterJunkArticles([
      { title: 'OpenAI 发布 GPT-6：推理能力大幅提升', body: '评测显示多项基准刷新纪录', source_url: 'https://j.com/4' },
      { title: 'Anthropic 更新 Claude 使用政策', body: '', source_url: 'https://j.com/5' },
    ]);
    expect(kept).toHaveLength(2);
  });
});

describe('时间窗过滤 filterStaleArticles', () => {
  it('发布时间早于 48 小时的旧文被丢弃', async () => {
    const { filterStaleArticles } = await import('../crawler/filter');
    // 基准与 publish_at 必须同源动态换算：固定基准 + 动态 Date.now 混用会在跨天后失效
    const now = new Date('2026-12-25T10:00:00Z');
    const kept = filterStaleArticles(
      [{ title: 'OpenAI 发布 GPT-6 新模型', body: '正文', source_url: 'https://s.com/1', publish_at: new Date(now.getTime() - 49 * 3600 * 1000) }],
      now
    );
    expect(kept).toHaveLength(0);
  });

  it('发布时间在 48 小时内的文章保留', async () => {
    const { filterStaleArticles } = await import('../crawler/filter');
    const kept = filterStaleArticles(
      [{ title: 'OpenAI 发布 GPT-6 新模型', body: '正文', source_url: 'https://s.com/2', publish_at: new Date('2026-12-23T11:00:00Z') }],
      new Date('2026-12-25T10:00:00Z')
    );
    expect(kept).toHaveLength(1);
  });

  it('无发布时间的文章保留（入库时以当前时间兜底）', async () => {
    const { filterStaleArticles } = await import('../crawler/filter');
    const kept = filterStaleArticles(
      [{ title: 'OpenAI 发布 GPT-6 新模型', body: '正文', source_url: 'https://s.com/3' }],
      new Date('2026-12-25T10:00:00Z')
    );
    expect(kept).toHaveLength(1);
  });
});

describe('同事件标题去重 dedup', () => {
  it('已知的同事件标题对（相似度 0.306 的改写报道）被识别为重复', async () => {
    const { findDuplicateTitle } = await import('../crawler/dedup');
    const dup = findDuplicateTitle(
      '首尔市将青年 AI 成长券申请提前至 2027 年 1 月 4 日',
      ['韩国首尔将发放“AI 成长券”：2027 年 1 月 4 日起所有居住青年均可申请，免费使用高性能模型']
    );
    expect(dup).not.toBeNull();
  });

  it('不同事件的标题（相似度 0.163）不误判为重复', async () => {
    const { findDuplicateTitle } = await import('../crawler/dedup');
    const dup = findDuplicateTitle(
      'Anthropic 为 Claude Code 加入跨项目通信支持',
      ['高盛首席美国经济学家警告：明年消费电子还得涨价']
    );
    expect(dup).toBeNull();
  });

  it('标点、大小写与空白差异不影响重复判定', async () => {
    const { findDuplicateTitle } = await import('../crawler/dedup');
    const dup = findDuplicateTitle(
      'OpenAI 计划开设自营体验空间，展示、销售神秘硬件设备',
      ['OpenAI计划开设自营体验空间销售首款硬件设备']
    );
    expect(dup).not.toBeNull();
  });

  it('同事件双源报道时聚合站版本胜出（保留 aihot 丢弃 IT之家）', async () => {
    const { preferAggregatorWinner } = await import('../crawler/dedup');
    expect(preferAggregatorWinner('https://www.ithome.com/0/1.htm', 'https://aihot.news/items/abc')).toBe('b');
    expect(preferAggregatorWinner('https://www.qbitai.com/feed', 'https://www.ithome.com/0/1.htm')).toBe('a');
  });

  it('两个都非聚合站时保留先到的一版', async () => {
    const { preferAggregatorWinner } = await import('../crawler/dedup');
    expect(preferAggregatorWinner('https://a.com/1', 'https://b.com/2')).toBe('a');
  });
});

describe('HN 响应解析 extractHnArticles', () => {
  it('从 HN Algolia 响应提取文章字段，无链接条目被过滤', async () => {
    const { extractHnArticles } = await import('../crawler/hn');
    const articles = extractHnArticles({
      hits: [
        { title: 'GPT-5 released', url: 'https://openai.com/gpt5', story_text: 'Big news' },
        { title: 'Ask HN: favorite editor', url: null, story_text: null },
        { title: 'Show HN: my AI agent', url: 'https://example.com/x', story_text: null },
      ],
    });
    expect(articles).toEqual([
      { title: 'GPT-5 released', body: 'Big news', source_url: 'https://openai.com/gpt5' },
      { title: 'Show HN: my AI agent', body: '', source_url: 'https://example.com/x' },
    ]);
  });

  it('story_text 中的 HTML 标签被去除，实体被解码为纯文本', async () => {
    const { extractHnArticles } = await import('../crawler/hn');
    const articles = extractHnArticles({
      hits: [
        {
          title: 'AI news with html body',
          url: 'https://example.com/html',
          story_text:
            '<p>Hello &amp; welcome</p><a href="https://x.com">link</a>&quot;quoted&quot; &#x27;s&#x27;',
        },
      ],
    });
    expect(articles[0].body).toBe('Hello & welcome link "quoted" \'s\'');
  });

  it('响应缺少 hits 或为空时返回空数组', async () => {
    const { extractHnArticles } = await import('../crawler/hn');
    expect(extractHnArticles({})).toEqual([]);
    expect(extractHnArticles({ hits: [] })).toEqual([]);
  });
});

describe('抓取录入 ingestArticles', () => {
  it('源请求挂起时按超时时间中断，不会无限等待', async () => {
    const { fetchArticlesFromSource } = await import('../crawler/sources');
    const origFetch = globalThis.fetch;
    // 模拟永不返回且监听 abort 信号的挂起连接
    globalThis.fetch = ((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('This operation was aborted')));
      })) as typeof fetch;
    try {
      const source = {
        id: 1,
        name: '挂起源',
        type: 'rss' as const,
        url: 'https://hang.example/rss',
        limit_count: 10,
        enabled: true,
        backup_of_id: null,
      };
      await expect(fetchArticlesFromSource(source, 50)).rejects.toThrow(/aborted/);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('筛选后的新文章直接发布入库，已存在的 source_url 跳过并返回统计', async () => {
    const pool = getTestPool();
    await pool.query(
      `INSERT INTO contents (type, title, body, source_url, status, publish_at)
       VALUES ('news', '旧新闻', '', 'https://dup.com/1', 'published', now())`
    );
    const { ingestArticles } = await import('../crawler/ingest');
    const fakeFetcher = async () => [
      { title: 'OpenAI 发布 GPT-6 新模型', body: '多项基准测试刷新纪录', source_url: 'https://new.com/1' },
      { title: '旧新闻重复：大模型又传新进展', body: '', source_url: 'https://dup.com/1' },
      { title: '爬山攻略', body: '', source_url: 'https://off.com/1' },
    ];

    const stats = await ingestArticles(pool, fakeFetcher);

    expect(stats).toEqual({ fetched: 3, inserted: 1, skipped: 1, failed: 0, junk_filtered: 1, ai_filtered: 0, dup_filtered: 0, stale_filtered: 0 });

    const { rows } = await pool.query<{
      title: string;
      type: string;
      status: string;
      publish_at: Date | null;
      author_id: string | null;
    }>(
      'SELECT title, type, status, publish_at, author_id FROM contents WHERE source_url = $1',
      ['https://new.com/1']
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('OpenAI 发布 GPT-6 新模型');
    expect(rows[0].type).toBe('news');
    expect(rows[0].status).toBe('published');
    expect(rows[0].publish_at).not.toBeNull();
    expect(rows[0].author_id).toBeNull();

    const off = await pool.query('SELECT 1 FROM contents WHERE source_url = $1', [
      'https://off.com/1',
    ]);
    expect(off.rowCount).toBe(0);
  });

  it('同一批抓取结果内的重复链接只入库一次', async () => {
    const pool = getTestPool();
    const { ingestArticles } = await import('../crawler/ingest');
    const fakeFetcher = async () => [
      { title: 'OpenAI 发布 GPT-6 完整实录', body: '', source_url: 'https://same.com/1' },
      { title: 'Anthropic 更新 Claude 使用政策', body: '', source_url: 'https://same.com/1' },
    ];

    const stats = await ingestArticles(pool, fakeFetcher);

    expect(stats).toEqual({ fetched: 2, inserted: 1, skipped: 1, failed: 0, junk_filtered: 0, ai_filtered: 0, dup_filtered: 0, stale_filtered: 0 });
    const { rowCount } = await pool.query('SELECT 1 FROM contents WHERE source_url = $1', [
      'https://same.com/1',
    ]);
    expect(rowCount).toBe(1);
  });

  it('文章自带发布时间（RSS pubDate）时入库使用该时间', async () => {
    const pool = getTestPool();
    const { ingestArticles } = await import('../crawler/ingest');
    const pubDate = new Date(Date.now() - 3600 * 1000);
    const fakeFetcher = async () => [
      { title: 'GPT-6 上周发布', body: '', source_url: 'https://rss.com/1', publish_at: pubDate },
    ];

    await ingestArticles(pool, fakeFetcher);

    const { rows } = await pool.query<{ publish_at: Date }>(
      'SELECT publish_at FROM contents WHERE source_url = $1',
      ['https://rss.com/1']
    );
    expect(rows[0].publish_at.getTime()).toBe(pubDate.getTime());
  });

  it('单条入库失败时跳过该条并计入 failed，不阻断其余文章', async () => {
    const { ingestArticles } = await import('../crawler/ingest');
    // fake pool：近期标题查询与 existing 检查返回空，insert 时对坏数据抛错
    const pool = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql.includes('SELECT title FROM contents')) {
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes('SELECT source_url FROM contents')) {
          return { rows: [], rowCount: 0 };
        }
        const title = String(params?.[0]);
        if (title.includes('坏数据')) {
          throw new Error('invalid input syntax');
        }
        return { rows: [{ id: 1 }], rowCount: 1 };
      },
    } as unknown as import('pg').Pool;

    const stats = await ingestArticles(pool, async () => [
      { title: 'OpenAI 正常条目', body: '', source_url: 'https://ok.com/1' },
      { title: 'GPT 坏数据条目测试用例', body: '', source_url: 'https://bad.com/1' },
      { title: 'Gemini 正常条目', body: '', source_url: 'https://ok.com/2' },
    ]);

    expect(stats).toEqual({ fetched: 3, inserted: 2, skipped: 0, failed: 1, junk_filtered: 0, ai_filtered: 0, dup_filtered: 0, stale_filtered: 0 });
  });

  it('多个无主备关系的源并行抓取，不必逐源排队', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [1, 2, 3].map(i => ({
      id: i,
      name: `源${i}`,
      type: 'rss' as const,
      url: `https://p${i}.com/rss`,
      limit_count: 10,
      enabled: true,
      backup_of_id: null,
    }));
    let active = 0;
    let maxActive = 0;
    const fetcherFor = async (source: { name: string }) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 80));
      active--;
      return [
        {
          title: 'OpenAI 并行文章',
          body: '',
          source_url: `https://parallel.com/${source.name}`,
        },
      ];
    };

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined);

    expect(results).toHaveLength(3);
    expect(maxActive).toBeGreaterThanOrEqual(2);
  });

  it('多源抓取 runCrawl：逐源抓取录入，单源失败不阻断其他源', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: '好源', type: 'rss' as const, url: 'https://ok.com/rss', limit_count: 10, enabled: true, backup_of_id: null },
      { id: 2, name: '坏源', type: 'rss' as const, url: 'https://bad.com/rss', limit_count: 10, enabled: true, backup_of_id: null },
    ];
    const fetcherFor = async (source: { name: string }) => {
      if (source.name === '坏源') throw new Error('源站超时');
      return [{ title: 'OpenAI 大新闻', body: 'n', source_url: 'https://ok.com/1' }];
    };

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined);

    expect(results).toEqual([
      { source: '好源', fetched: 1, inserted: 1, skipped: 0, failed: 0, junk_filtered: 0, ai_filtered: 0, dup_filtered: 0, stale_filtered: 0 },
      { source: '坏源', fetched: 0, inserted: 0, skipped: 0, failed: 0, junk_filtered: 0, ai_filtered: 0, dup_filtered: 0, stale_filtered: 0, error: '源站超时' },
    ]);
    const { rowCount } = await pool.query('SELECT 1 FROM contents WHERE source_url = $1', [
      'https://ok.com/1',
    ]);
    expect(rowCount).toBe(1);
  });

  it('跨源同事件报道只保留聚合站版本，另一版本计入 dup_filtered', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: 'IT之家', type: 'rss' as const, url: 'https://www.ithome.com/rss/', limit_count: 10, enabled: true, backup_of_id: null },
      { id: 2, name: 'AIHOT 精选', type: 'html' as const, url: 'https://aihot.news/', limit_count: 10, enabled: true, backup_of_id: null },
    ];
    const fetcherFor = async (source: { name: string }) => {
      if (source.name === 'IT之家') {
        return [{
          title: '韩国首尔将发放“AI 成长券”：2027 年 1 月 4 日起所有居住青年均可申请，免费使用高性能模型',
          body: '首尔市宣布青年 AI 成长券政策',
          source_url: 'https://www.ithome.com/0/99.htm',
        }];
      }
      return [{
        title: '首尔市将青年 AI 成长券申请提前至 2027 年 1 月 4 日',
        body: '首尔市宣布青年 AI 成长券政策调整',
        source_url: 'https://aihot.news/items/growth-coupon',
      }];
    };

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined);

    const aggregator = results.find(r => r.source === 'AIHOT 精选');
    const general = results.find(r => r.source === 'IT之家');
    expect(aggregator?.inserted).toBe(1);
    expect(general?.inserted).toBe(0);
    expect(general?.dup_filtered).toBe(1);
    const only = await pool.query("SELECT substring(source_url from '//([^/]+)') AS domain FROM contents WHERE type='news'");
    expect(only.rowCount).toBe(1);
    expect((only.rows[0] as { domain: string }).domain).toBe('aihot.news');
  });

  it('促销导购条目不入库并计入 junk_filtered', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: 'IT之家', type: 'rss' as const, url: 'https://www.ithome.com/rss/', limit_count: 10, enabled: true, backup_of_id: null },
    ];
    const fetcherFor = async () => [
      { title: '影驰 AI 主机开售：售价 39999 元，搭载锐龙 AI Max+ 395', body: '两款配置均已上架电商平台', source_url: 'https://www.ithome.com/0/100.htm' },
    ];

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined);

    expect(results[0].junk_filtered).toBe(1);
    expect(results[0].inserted).toBe(0);
  });

  it('与 AI 无关的科技资讯不入库并计入 ai_filtered', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: 'IT之家', type: 'rss' as const, url: 'https://www.ithome.com/rss/', limit_count: 10, enabled: true, backup_of_id: null },
    ];
    const fetcherFor = async () => [
      { title: '高盛警告明年消费电子涨价', body: '受数据中心扩产影响硬件价格持续上涨', source_url: 'https://www.ithome.com/0/101.htm' },
    ];

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined);

    expect(results[0].ai_filtered).toBe(1);
    expect(results[0].inserted).toBe(0);
  });

  it('标题与近 7 天已发布文章同事件时不再重复入库', async () => {
    const pool = getTestPool();
    await pool.query(
      `INSERT INTO contents (type, title, body, source_url, status, publish_at)
       VALUES ('news', 'OpenAI 发布 GPT-6：推理能力大幅提升', '', 'https://old.com/1', 'published', now())`
    );
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: 'IT之家', type: 'rss' as const, url: 'https://www.ithome.com/rss/', limit_count: 10, enabled: true, backup_of_id: null },
    ];
    const fetcherFor = async () => [
      { title: 'OpenAI GPT-6 正式发布：推理能力大幅跃升', body: '多项基准刷新纪录', source_url: 'https://www.ithome.com/0/102.htm' },
    ];

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined);

    expect(results[0].dup_filtered).toBe(1);
    expect(results[0].inserted).toBe(0);
  });

  it('发布时间超过 48 小时的旧文不入库并计入 stale_filtered', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: 'IT之家', type: 'rss' as const, url: 'https://www.ithome.com/rss/', limit_count: 10, enabled: true, backup_of_id: null },
    ];
    const fetcherFor = async () => [
      {
        title: 'OpenAI 发布 GPT-6 新模型',
        body: '多项基准刷新纪录',
        source_url: 'https://www.ithome.com/0/200.htm',
        publish_at: new Date(Date.now() - 49 * 3600 * 1000),
      },
    ];

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined);

    expect(results[0].stale_filtered).toBe(1);
    expect(results[0].inserted).toBe(0);
    const { rowCount } = await pool.query('SELECT 1 FROM contents WHERE source_url = $1', [
      'https://www.ithome.com/0/200.htm',
    ]);
    expect(rowCount).toBe(0);
  });

  it('注入 LLM 打分器时按分数剔除低分条目（标题含关键词但打分不过也删）', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: 'IT之家', type: 'rss' as const, url: 'https://www.ithome.com/rss/', limit_count: 10, enabled: true, backup_of_id: null },
    ];
    const fetcherFor = async () => [
      { title: 'OpenAI 发布 GPT-6 新模型', body: '多项基准刷新纪录', source_url: 'https://www.ithome.com/0/300.htm' },
      { title: 'AI 数据中心带动台积电产能', body: '先进制程满载', source_url: 'https://www.ithome.com/0/301.htm' },
    ];
    // 打分器只放行第一条
    const scorer = async (articles: { title: string; body: string; source_url: string }[]) =>
      articles.filter(a => a.source_url.endsWith('300.htm'));

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined, scorer);

    expect(results[0].ai_filtered).toBe(1);
    expect(results[0].inserted).toBe(1);
    const second = await pool.query('SELECT 1 FROM contents WHERE source_url = $1', [
      'https://www.ithome.com/0/301.htm',
    ]);
    expect(second.rowCount).toBe(0);
  });

  it('LLM 打分器抛错时回退关键词判定，不阻断抓取', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: 'IT之家', type: 'rss' as const, url: 'https://www.ithome.com/rss/', limit_count: 10, enabled: true, backup_of_id: null },
    ];
    const fetcherFor = async () => [
      { title: 'OpenAI 发布 GPT-6 新模型', body: '多项基准刷新纪录', source_url: 'https://www.ithome.com/0/302.htm' },
      { title: '明天的天气预报和出行指南', body: '多云转晴适合出游', source_url: 'https://www.ithome.com/0/303.htm' },
    ];
    const scorer = async () => {
      throw new Error('LLM 服务不可用');
    };

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined, scorer);

    // 关键词判定：第一条命中保留，第二条无关剔除
    expect(results[0].ai_filtered).toBe(1);
    expect(results[0].inserted).toBe(1);
    const { rowCount } = await pool.query('SELECT 1 FROM contents WHERE source_url = $1', [
      'https://www.ithome.com/0/302.htm',
    ]);
    expect(rowCount).toBe(1);
  });

  it('主源本轮抓取成功时备份源被跳过，不发起请求', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: 'AI观潮精选', type: 'rss' as const, url: 'https://aiguanchao.com/feed/featured.xml', limit_count: 10, enabled: true, backup_of_id: null },
      { id: 2, name: 'AIHOT 精选', type: 'html' as const, url: 'https://aihot.news/', limit_count: 10, enabled: true, backup_of_id: 1 },
    ];
    const requested: string[] = [];
    const fetcherFor = async (source: { name: string; url: string }) => {
      requested.push(source.url);
      return [{ title: 'OpenAI 主源文章', body: '', source_url: `https://x.com/${source.name}` }];
    };

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined);

    expect(results.find(r => r.source === 'AI观潮精选')?.inserted).toBe(1);
    const backup = results.find(r => r.source === 'AIHOT 精选');
    expect(backup?.fetched).toBe(0);
    expect(backup?.note).toContain('主源');
    expect(requested.some(u => u.includes('aihot.news'))).toBe(false);
  });

  it('主源 id 为 pg bigint 字符串时备份源同样被跳过', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    // pg 对 bigint 列返回字符串，integer 列返回数字——模拟真实查询结果的类型差异
    const sources = [
      { id: '12' as number | string, name: 'AI观潮精选', type: 'rss' as const, url: 'https://aiguanchao.com/feed/featured.xml', limit_count: 10, enabled: true, backup_of_id: null },
      { id: 14, name: 'AIHOT 精选', type: 'html' as const, url: 'https://aihot.news/', limit_count: 10, enabled: true, backup_of_id: 12 },
    ];
    const requested: string[] = [];
    const fetcherFor = async (source: { name: string; url: string }) => {
      requested.push(source.url);
      return [{ title: 'OpenAI 主源文章', body: '', source_url: `https://x.com/${source.name}` }];
    };

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined);

    const backup = results.find(r => r.source === 'AIHOT 精选');
    expect(backup?.fetched).toBe(0);
    expect(backup?.note).toContain('主源');
    expect(requested.some(u => u.includes('aihot.news'))).toBe(false);
  });

  it('主源失败时备份源正常抓取入库', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: 'AI观潮精选', type: 'rss' as const, url: 'https://aiguanchao.com/feed/featured.xml', limit_count: 10, enabled: true, backup_of_id: null },
      { id: 2, name: 'AIHOT 精选', type: 'html' as const, url: 'https://aihot.news/', limit_count: 10, enabled: true, backup_of_id: 1 },
    ];
    const fetcherFor = async (source: { name: string; url: string }) => {
      if (source.name === 'AI观潮精选') throw new Error('HTTP 500');
      return [{ title: 'OpenAI 备份文章', body: '', source_url: 'https://aihot.news/items/backup1' }];
    };

    const results = await runCrawl(pool, sources, fetcherFor, () => undefined);

    expect(results.find(r => r.source === 'AI观潮精选')?.error).toBe('HTTP 500');
    expect(results.find(r => r.source === 'AIHOT 精选')?.inserted).toBe(1);
    const { rowCount } = await pool.query(
      'SELECT 1 FROM contents WHERE source_url = $1',
      ['https://aihot.news/items/backup1']
    );
    expect(rowCount).toBe(1);
  });
});

describe('抓取历史 GET /api/admin/crawler/history', () => {
  it('管理员触发抓取后可查询到本轮历史（含逐源明细与耗时）', async () => {
    await seedTestSource();
    const { buildApp } = await import('../app');
    const fakeFetcherFor = async () => [
      { title: 'OpenAI 发布 GPT-6', body: 'n', source_url: 'https://api-test.com/hist1' },
    ];
    const app = await buildApp({
      pool: getTestPool(),
      fetcherFor: fakeFetcherFor,
      detailFetcherFor: () => undefined,
    });
    const admin = await loginAs(app, 'histadmin', true);

    await app.inject({
      method: 'POST',
      url: '/api/admin/crawler/run',
      headers: { cookie: admin.cookie },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/crawler/history',
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    expect(body.data.items).toHaveLength(1);
    const run = body.data.items[0];
    expect(run.elapsed_seconds).toEqual(expect.any(Number));
    expect(run.started_at).toEqual(expect.any(String));
    expect(run.results).toEqual([
      { source: '测试源', fetched: 1, inserted: 1, skipped: 0, failed: 0, junk_filtered: 0, ai_filtered: 0, dup_filtered: 0, stale_filtered: 0 },
    ]);
  });

  it('未登录访问抓取历史返回 401', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });

    const res = await app.inject({ method: 'GET', url: '/api/admin/crawler/history' });

    expect(res.statusCode).toBe(401);
  });

  it('普通用户访问抓取历史返回 403', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const user = await loginAs(app, 'histuser', false);

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/crawler/history',
      headers: { cookie: user.cookie },
    });

    expect(res.statusCode).toBe(403);
  });
});

describe('RSS 解析 parseRssXml', () => {
  it('解析 RSS 条目映射 title/link/pubDate/contentSnippet', async () => {
    const { parseRssXml } = await import('../crawler/rss');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title>IT之家：大模型又更新了</title>
          <link>https://www.ithome.com/0/1.htm</link>
          <pubDate>Mon, 22 Dec 2026 10:00:00 GMT</pubDate>
          <description>大模型更新摘要</description>
        </item>
        <item>
          <title>TechCrunch: GPT-6 benchmarks</title>
          <link>https://techcrunch.com/gpt6</link>
          <pubDate>Tue, 23 Dec 2026 09:00:00 GMT</pubDate>
          <description>benchmark results</description>
        </item>
      </channel></rss>`;

    const articles = await parseRssXml(xml);

    expect(articles).toHaveLength(2);
    expect(articles[0]).toEqual({
      title: 'IT之家：大模型又更新了',
      body: '大模型更新摘要',
      source_url: 'https://www.ithome.com/0/1.htm',
      publish_at: new Date('2026-12-22T10:00:00Z'),
    });
    expect(articles[1].publish_at).toEqual(new Date('2026-12-23T09:00:00Z'));
  });

  it('缺少标题或链接的条目被过滤，无 pubDate 时 publish_at 缺省', async () => {
    const { parseRssXml } = await import('../crawler/rss');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item><title>无链接的条目</title><description>x</description></item>
        <item><link>https://a.com/9</link><description>x</description></item>
        <item><title>正常条目</title><link>https://a.com/8</link></item>
      </channel></rss>`;

    const articles = await parseRssXml(xml);

    expect(articles).toHaveLength(1);
    expect(articles[0].title).toBe('正常条目');
    expect(articles[0].publish_at).toBeUndefined();
  });

  it('pubDate 格式非法时 publish_at 归为缺省，contentSnippet 缺省为空正文', async () => {
    const { parseRssXml } = await import('../crawler/rss');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title>AI 动态：日期坏了的条目</title>
          <link>https://a.com/bad-date</link>
          <pubDate>这不是日期</pubDate>
        </item>
      </channel></rss>`;

    const articles = await parseRssXml(xml);

    expect(articles).toHaveLength(1);
    expect(articles[0].publish_at).toBeUndefined();
    expect(articles[0].body).toBe('');
  });
});

describe('HTML 卡片解析 parseAihotCards', () => {
  const SAMPLE_HTML = `<ol><li data-card-key="s:fa8510e6:2026-12-23"><a href="/items/fa8510e6-c5d0-405a-b6a2-0640ff768777">
    <span class="num">1</span>
    <span class="line-clamp-2 min-w-0 text-ui-body-sm">Anthropic 发布 Claude Opus 5.6 与<!-- --> Sonnet 5.6</span>
    <span title="AWS Machine Learning Blog、Noah Zweben、Perplexity">来源标签</span>
  </a><div><p class="line-clamp-1 text-ui-label text-note">推荐理由：<!-- -->转发者引用 METR 对 Anthropic 的对齐评估细节。</p></div></li>
  <li data-card-key="s:2d245d5e:2026-12-23"><a href="/story/2d245d5e-7ac2-46cb-8c2d-f9eb13c03136">
    <span class="num">2</span>
    <span class="line-clamp-1 min-w-0">GPT-Ada 演示了什么</span>
  </a></li>
  <li><a href="/articles/not-a-story"><span class="line-clamp-1">非卡片链接条目</span></a></li></ol>`;

  it('提取卡片标题/聚合页链接/推荐理由/来源标签并拼接正文，剥离水合注释', async () => {
    const { parseAihotCards } = await import('../crawler/html');

    const articles = parseAihotCards(SAMPLE_HTML);

    expect(articles).toHaveLength(2);
    // 主卡片是 /items/ 链接
    expect(articles[0]).toMatchObject({
      title: 'Anthropic 发布 Claude Opus 5.6 与 Sonnet 5.6',
      source_url: 'https://aihot.news/items/fa8510e6-c5d0-405a-b6a2-0640ff768777',
      body: '转发者引用 METR 对 Anthropic 的对齐评估细节。（来源：AWS Machine Learning Blog、Noah Zweben、Perplexity）',
    });
  });

  it('无推荐理由与来源标签的卡片正文为空，/story 简卡兼容，非卡片链接条目被过滤', async () => {
    const { parseAihotCards } = await import('../crawler/html');

    const articles = parseAihotCards(SAMPLE_HTML);

    expect(articles[1]).toEqual({
      title: 'GPT-Ada 演示了什么',
      body: '',
      source_url: 'https://aihot.news/story/2d245d5e-7ac2-46cb-8c2d-f9eb13c03136',
    });
  });
});

/** 注册并登录用户；isAdmin=true 时直接在库里把该用户提升为管理员 */
async function loginAs(
  app: import('fastify').FastifyInstance,
  username: string,
  isAdmin: boolean
): Promise<{ cookie: string }> {
  await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: '123456' },
  });
  if (isAdmin) {
    await getTestPool().query('UPDATE users SET role = $1 WHERE username = $2', [
      'admin',
      username,
    ]);
  }
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: '123456' },
  });
  const token = login.cookies.find(c => c.name === 'token');
  if (!token) throw new Error('登录失败：未拿到 token cookie');
  return { cookie: `token=${token.value}` };
}

describe('定时抓取设置 GET/PUT /api/admin/crawler/settings', () => {
  it('GET 返回当前间隔，默认 30 分钟', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'setadmin1', true);

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/crawler/settings',
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);
    expect(res.json().data.interval_minutes).toBe(30);
  });

  it('PUT 有效间隔保存后 GET 返回新值', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'setadmin2', true);

    const put = await app.inject({
      method: 'PUT',
      url: '/api/admin/crawler/settings',
      headers: { cookie: admin.cookie, 'content-type': 'application/json' },
      payload: { interval_minutes: 120 },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().data.interval_minutes).toBe(120);

    const get = await app.inject({
      method: 'GET',
      url: '/api/admin/crawler/settings',
      headers: { cookie: admin.cookie },
    });
    expect(get.json().data.interval_minutes).toBe(120);
  });

  it('PUT 非法值（0、5000、非整数、非数字）返回 400 且设置不变', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const admin = await loginAs(app, 'setadmin3', true);

    for (const bad of [0, 5000, 1.5, 'abc']) {
      const res = await app.inject({
        method: 'PUT',
        url: '/api/admin/crawler/settings',
        headers: { cookie: admin.cookie, 'content-type': 'application/json' },
        payload: { interval_minutes: bad },
      });
      expect(res.statusCode).toBe(400);
    }

    const get = await app.inject({
      method: 'GET',
      url: '/api/admin/crawler/settings',
      headers: { cookie: admin.cookie },
    });
    expect(get.json().data.interval_minutes).toBe(30);
  });

  it('普通用户读写设置返回 403', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const alice = await loginAs(app, 'setalice', false);

    const get = await app.inject({
      method: 'GET',
      url: '/api/admin/crawler/settings',
      headers: { cookie: alice.cookie },
    });
    expect(get.statusCode).toBe(403);

    const put = await app.inject({
      method: 'PUT',
      url: '/api/admin/crawler/settings',
      headers: { cookie: alice.cookie, 'content-type': 'application/json' },
      payload: { interval_minutes: 60 },
    });
    expect(put.statusCode).toBe(403);
  });

  it('设置行被删除时 getCrawlIntervalMinutes 回退默认 30', async () => {
    const pool = getTestPool();
    const { setCrawlIntervalMinutes, getCrawlIntervalMinutes } = await import('../crawler/settings');
    await setCrawlIntervalMinutes(pool, 90);
    await pool.query('DELETE FROM app_settings WHERE key = $1', ['crawl_interval_minutes']);
    expect(await getCrawlIntervalMinutes(pool)).toBe(30);
  });
});

/** 清空源表并写入一个测试源（隔离真实默认源） */
async function seedTestSource(): Promise<void> {
  await getTestPool().query('TRUNCATE crawl_sources RESTART IDENTITY CASCADE');
  await getTestPool().query(
    `INSERT INTO crawl_sources (name, type, url) VALUES ('测试源', 'rss', 'https://test.com/rss')`
  );
}

describe('手动触发抓取 POST /api/admin/crawler/run', () => {

  it('管理员触发后按源表抓取并返回逐源统计', async () => {
    await seedTestSource();
    const { buildApp } = await import('../app');
    const fakeFetcherFor = async () => [
      { title: 'OpenAI 发布 GPT-6', body: 'n', source_url: 'https://api-test.com/1' },
    ];
    const app = await buildApp({
      pool: getTestPool(),
      fetcherFor: fakeFetcherFor,
      detailFetcherFor: () => undefined,
    });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/crawler/run',
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    expect(body.data.results).toEqual([
      { source: '测试源', fetched: 1, inserted: 1, skipped: 0, failed: 0, junk_filtered: 0, ai_filtered: 0, dup_filtered: 0, stale_filtered: 0 },
    ]);

    const { rowCount } = await getTestPool().query(
      'SELECT 1 FROM contents WHERE source_url = $1 AND status = $2',
      ['https://api-test.com/1', 'published']
    );
    expect(rowCount).toBe(1);
  });

  it('普通用户触发返回 403', async () => {
    await seedTestSource();
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });
    const alice = await loginAs(app, 'alice', false);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/crawler/run',
      headers: { cookie: alice.cookie },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(1);
  });

  it('未登录触发返回 401', async () => {
    const { buildApp } = await import('../app');
    const app = await buildApp({ pool: getTestPool(), fetcherFor: async () => [] });

    const res = await app.inject({ method: 'POST', url: '/api/admin/crawler/run' });

    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe(1);
  });

  it('单源故障时该源记录 error，其余源不受阻断', async () => {
    await seedTestSource();
    const { buildApp } = await import('../app');
    const app = await buildApp({
      pool: getTestPool(),
      fetcherFor: async () => {
        throw new Error('源站超时');
      },
    });
    const admin = await loginAs(app, 'admin', true);

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/crawler/run',
      headers: { cookie: admin.cookie },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(0);
    expect(body.data.results[0].error).toContain('源站超时');
    expect(body.data.results[0].inserted).toBe(0);
  });
});
