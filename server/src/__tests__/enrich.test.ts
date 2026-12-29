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

describe('详情提取 extractArticleDetail', () => {
  it('提取 og:image 封面地址（property 与 content 属性顺序互换也能提取）', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const a = extractArticleDetail(
      '<html><head><meta property="og:image" content="https://img.com/cover.jpg"></head></html>'
    );
    const b = extractArticleDetail(
      '<html><head><meta content="https://img.com/cover.jpg" property="og:image"></head></html>'
    );
    expect(a.coverUrl).toBe('https://img.com/cover.jpg');
    expect(b.coverUrl).toBe('https://img.com/cover.jpg');
  });

  it('og:image 为 javascript: 或 data: 协议时拒绝，封面为空', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const a = extractArticleDetail(
      '<meta property="og:image" content="javascript:alert(1)">'
    );
    const b = extractArticleDetail('<meta property="og:image" content="data:text/html,x">');
    expect(a.coverUrl).toBeNull();
    expect(b.coverUrl).toBeNull();
  });

  it('无 og:image 时封面为空', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    expect(extractArticleDetail('<html><body>正文</body></html>').coverUrl).toBeNull();
  });

  it('提取 article 标签内全文：script/style/HTML 注释被剥离，段落保留换行', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const html = `
      <html><head><!--hydration comment--></head>
      <body>
        <nav>导航噪音</nav>
        <article>
          <script>var tracking = 1;</script>
          <style>.a { color: red; }</style>
          <!--React 水合注释-->
          <p>第一段讲大模型。</p>
          <p>第二段讲智能体。</p>
        </article>
      </body></html>`;
    const detail = extractArticleDetail(html);
    expect(detail.body).toContain('第一段讲大模型。');
    expect(detail.body).toContain('第二段讲智能体。');
    expect(detail.body).not.toContain('导航噪音');
    expect(detail.body).not.toContain('var tracking');
    expect(detail.body).not.toContain('color: red');
    expect(detail.body).not.toContain('<!--');
  });

  it('无 article 标签时回退从 body 提取正文', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(
      '<html><body><p>大模型正文内容</p></body></html>'
    );
    expect(detail.body).toContain('大模型正文内容');
  });
});

describe('正文降噪 extractArticleDetail', () => {
  // IT之家型页面：无 article 标签，post_content 容器内是正文，头尾是全站导航与页脚
  const ithomeFixture = `
    <html><body>
      <div class="nav">首页IT圈设置投稿订阅RSS</div>
      <ul class="menu"><li>业界</li><li>手机</li><li>电脑</li></ul>
      <div class="crumb">首页 > 数码之家 > 电脑硬件</div>
      <div class="fl content">
        <div class="post_content " id="paragraph">
          <p>IT之家 12 月 24 日消息，微星宣布为其迷你主机推出新配置，售价四万元。</p>
          <p>得益于内置的超级芯片，该主机可提供一拍浮点的稀疏算力，配合大内存可本地运行模型。</p>
          <p>在接口方面，其内置最新无线网卡，提供多个高速接口与视频输出。</p>
          <p>京东链接直达。广告声明：文内含有的对外跳转链接，结果仅供参考。</p>
        </div>
      </div>
      <div class="related_post">
        <p>相关文章</p>
        <p>关键词：微星，迷你主机</p>
        <p>另一款迷你主机上市，售价七千元起</p>
      </div>
      <footer>软媒旗下网站版权所有青岛软媒网络科技有限公司版权所有</footer>
    </body></html>`;

  it('IT之家型页面：post_content 容器命中后只出正文，头尾噪音全部排除', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(ithomeFixture);
    expect(detail.body).toContain('微星宣布为其迷你主机推出新配置');
    expect(detail.body).toContain('内置最新无线网卡');
    // 头部导航/菜单/面包屑被排除
    expect(detail.body).not.toContain('首页IT圈设置');
    expect(detail.body).not.toContain('数码之家');
    // 尾部相关文章与页脚被排除
    expect(detail.body).not.toContain('另一款迷你主机上市');
    expect(detail.body).not.toContain('青岛软媒网络科技');
  });

  it('尾部锚点截断：正文内的广告声明及其后内容被丢弃', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(ithomeFixture);
    expect(detail.body).toContain('在接口方面');
    expect(detail.body).not.toContain('广告声明');
    expect(detail.body).not.toContain('京东链接直达');
  });

  it('容器未命中时回退 body：语义噪音标签与噪音容器被剥离', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const html = `
      <html><body>
        <nav>导航链接一排</nav>
        <header>站点标题横幅</header>
        <div class="recommend-list">猜你喜欢推荐文章一堆</div>
        <p>这是一段完整的正文内容，讲的是大模型技术的最新进展与落地应用。</p>
        <footer>版权所有备案号一堆</footer>
      </body></html>`;
    const detail = extractArticleDetail(html);
    expect(detail.body).toContain('大模型技术的最新进展');
    expect(detail.body).not.toContain('导航链接');
    expect(detail.body).not.toContain('站点标题横幅');
    expect(detail.body).not.toContain('猜你喜欢');
    expect(detail.body).not.toContain('版权所有');
  });

  it('降容不误伤：容器与噪音剥离后无正文时保留回退提取结果', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    // article 标签优先级最高，内部含锚点行时只截锚点之前
    const detail = extractArticleDetail(
      '<html><body><article><p>正文先行内容完整保留。</p><p>相关文章：更多好文推荐</p></article></body></html>'
    );
    expect(detail.body).toContain('正文先行内容完整保留');
    expect(detail.body).not.toContain('更多好文推荐');
  });

  // 量子位型页面：无 article 标签，class 为裸 article 的 div 容器内嵌套多个 div，头尾是站点框架
  const qbitaiFixture = `
    <html><body>
      <div class="logo"><a href="/">量子位首页</a></div>
      <div class="wxqr">扫码关注量子位</div>
      <div class="main"><div class="content">
        <div class="article">
          <h1>OpenAI算法专家具身创业</h1>
          <div class="article_info">作者克雷西发自凹非寺</div>
          <p>正文第一段讲机器人操作强化学习，将大语言模型方法迁移到物理世界。</p>
          <div class="inner_quote"><p>正文中的引用块内容也完整保留。</p></div>
          <p>正文第二段讲跨本体泛化能力与全栈通用具身智能。</p>
          <div class="share_box">分享到微博微信朋友圈一堆按钮</div>
        </div>
      </div></div>
      <footer>量子位QbitAI版权所有北京极客伙伴科技京ICP备</footer>
    </body></html>`;

  it('量子位型页面：裸 article 容器完整提取（嵌套 div 不提前截断），头尾站点框架排除', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(qbitaiFixture);
    expect(detail.body).toContain('正文第一段讲机器人操作强化学习');
    // 嵌套 div 内的内容不被首个闭合标签截断
    expect(detail.body).toContain('正文中的引用块内容也完整保留');
    expect(detail.body).toContain('正文第二段讲跨本体泛化能力');
    // 头部站点框架与尾部页脚排除
    expect(detail.body).not.toContain('扫码关注量子位');
    expect(detail.body).not.toContain('量子位首页');
    expect(detail.body).not.toContain('京ICP备');
    // 容器内噪音区块（分享按钮）剥离
    expect(detail.body).not.toContain('分享到微博微信朋友圈');
  });

  it('回退路径头部锚点豁免：站点框架行含锚点时跳过该行，不把整篇正文砍空', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(`
      <html><body>
        <div>扫码关注我们</div>
        <p>这是一段完整正文，讲大模型技术的最新进展与落地应用情况。</p>
        <p>正文第二段补充了更多技术细节与行业背景。</p>
      </body></html>`);
    expect(detail.body).toContain('大模型技术的最新进展');
    expect(detail.body).toContain('正文第二段');
    expect(detail.body).not.toContain('扫码关注');
  });
});

describe('bestblogs 文章适配', () => {
  it('bestblogs 文章地址改走内容接口提取全文，封面仍取页面 og:image', async () => {
    const origFetch = globalThis.fetch;
    const requested: string[] = [];
    const headerSeen: string[] = [];
    globalThis.fetch = ((url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url);
      requested.push(u);
      headerSeen.push(String((init?.headers as Record<string, string>)['accept-language'] ?? ''));
      if (u.includes('/api/proxy/resources/84ac6ff15f/content')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: {
                contentData: {
                  displayDocument:
                    '<html><body><p>正文第一段讲大模型技术演进。</p><p>正文第二段讲智能体落地。</p></body></html>',
                },
              },
            }),
            { status: 200 }
          )
        );
      }
      return Promise.resolve(
        new Response(
          '<html><head><meta property="og:image" content="https://img.com/bb.jpg"></head><body><p>页面摘要</p></body></html>',
          { status: 200 }
        )
      );
    }) as typeof fetch;
    try {
      const { fetchArticleDetail } = await import('../crawler/enrich');
      // 库中真实形态：无 www + utm 参数
      const detail = await fetchArticleDetail(
        'https://bestblogs.dev/article/84ac6ff15f?utm_source=rss'
      );
      expect(requested.some(u => u.includes('/api/proxy/resources/84ac6ff15f/content'))).toBe(true);
      expect(detail.body).toContain('正文第一段讲大模型技术演进。');
      expect(detail.body).toContain('正文第二段讲智能体落地。');
      expect(detail.coverUrl).toBe('https://img.com/bb.jpg');
      // 页面请求必须携带中文偏好，避免拿到英文页面变体导致正文只剩摘要
      expect(headerSeen.some(h => h.includes('zh-CN'))).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('bestblogs 内容接口失败时回退页面提取，不整体失败', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = ((url: RequestInfo | URL) => {
      const u = String(url);
      if (u.includes('/api/proxy/resources/')) {
        return Promise.reject(new Error('内容接口挂了'));
      }
      return Promise.resolve(
        new Response(
          '<html><body><p>页面可见的摘要文字。</p></body></html>',
          { status: 200 }
        )
      );
    }) as typeof fetch;
    try {
      const { fetchArticleDetail } = await import('../crawler/enrich');
      const detail = await fetchArticleDetail('https://www.bestblogs.dev/article/abc123');
      expect(detail.body).toContain('页面可见的摘要文字。');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('详情补抓 fetchArticleDetail', () => {
  it('请求原文页并返回提取出的全文与封面', async () => {
    const origFetch = globalThis.fetch;
    const requested: string[] = [];
    globalThis.fetch = ((url: RequestInfo | URL) => {
      requested.push(String(url));
      return Promise.resolve(
        new Response(
          '<html><head><meta property="og:image" content="https://img.com/c.jpg"></head><body><article><p>全文段落一。</p><p>全文段落二。</p></article></body></html>',
          { status: 200 }
        )
      );
    }) as typeof fetch;
    try {
      const { fetchArticleDetail } = await import('../crawler/enrich');
      const detail = await fetchArticleDetail('https://example.com/article/1');
      expect(requested).toEqual(['https://example.com/article/1']);
      expect(detail.body).toContain('全文段落一。');
      expect(detail.coverUrl).toBe('https://img.com/c.jpg');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('原文页请求失败时抛错，由上层统一容错', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new Error('连接失败'))) as typeof fetch;
    try {
      const { fetchArticleDetail } = await import('../crawler/enrich');
      await expect(fetchArticleDetail('https://down.com/1')).rejects.toThrow('连接失败');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('录入时详情补抓 ingestArticles 集成', () => {
  it('新文章入库后补抓全文与封面写回（全文更长时替换正文）', async () => {
    const pool = getTestPool();
    const { ingestArticles } = await import('../crawler/ingest');
    const fakeFetcher = async () => [
      { title: 'OpenAI 发布 GPT-7 新模型', body: '一句话摘要', source_url: 'https://news.com/1' },
    ];
    const fakeDetail = async () => ({
      body: '这是补抓回来的完整全文，比摘要长得多。\n第二段。',
      coverUrl: 'https://img.com/cover.jpg',
      bodyImages: [],
    });

    await ingestArticles(pool, fakeFetcher, fakeDetail);

    const { rows } = await pool.query<{ body: string; cover_url: string | null }>(
      'SELECT body, cover_url FROM contents WHERE source_url = $1',
      ['https://news.com/1']
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toContain('完整全文');
    expect(rows[0].cover_url).toBe('https://img.com/cover.jpg');
  });

  it('补抓的全文比摘要短时保留原摘要，不回退正文', async () => {
    const pool = getTestPool();
    const { ingestArticles } = await import('../crawler/ingest');
    const longSummary = '这条源摘要本身已经足够长，作为正文保留。'.repeat(5);
    const fakeFetcher = async () => [
      { title: '大模型周报', body: longSummary, source_url: 'https://news.com/2' },
    ];
    const fakeDetail = async () => ({ body: '短正文', coverUrl: 'https://img.com/c2.jpg', bodyImages: [] });

    await ingestArticles(pool, fakeFetcher, fakeDetail);

    const { rows } = await pool.query<{ body: string; cover_url: string | null }>(
      'SELECT body, cover_url FROM contents WHERE source_url = $1',
      ['https://news.com/2']
    );
    expect(rows[0].body).toBe(longSummary);
    expect(rows[0].cover_url).toBe('https://img.com/c2.jpg');
  });

  it('详情页请求失败时保留摘要、封面留空，整批录入不失败', async () => {
    const pool = getTestPool();
    const { ingestArticles } = await import('../crawler/ingest');
    const fakeFetcher = async () => [
      { title: 'OpenAI 发布重大 AI 新闻', body: '摘要正文', source_url: 'https://news.com/3' },
    ];
    const failingDetail = async () => {
      throw new Error('原文站拒绝访问');
    };

    const stats = await ingestArticles(pool, fakeFetcher, failingDetail);

    expect(stats).toEqual({ fetched: 1, inserted: 1, skipped: 0, failed: 0, junk_filtered: 0, ai_filtered: 0, dup_filtered: 0, stale_filtered: 0 });
    const { rows } = await pool.query<{ body: string; cover_url: string | null }>(
      'SELECT body, cover_url FROM contents WHERE source_url = $1',
      ['https://news.com/3']
    );
    expect(rows[0].body).toBe('摘要正文');
    expect(rows[0].cover_url).toBeNull();
  });

  it('未提供详情抓取器时不发任何请求，正文封面保持入库原样', async () => {
    const pool = getTestPool();
    const { ingestArticles } = await import('../crawler/ingest');
    let detailCalled = false;
    const spyDetail = async () => {
      detailCalled = true;
      return { body: 'x', coverUrl: null, bodyImages: [] };
    };
    const fakeFetcher = async () => [
      { title: 'GPT-8 发布', body: '摘要', source_url: 'https://news.com/4' },
    ];

    await ingestArticles(pool, fakeFetcher, undefined);
    expect(detailCalled).toBe(false);
  });
});

describe('runCrawl 详情补抓接线', () => {
  it('rss 源新文章自动补抓，hn 源跳过补抓', async () => {
    const pool = getTestPool();
    const { runCrawl } = await import('../crawler/ingest');
    const sources = [
      { id: 1, name: 'RSS源', type: 'rss' as const, url: 'https://r.com/feed', limit_count: 10, enabled: true, backup_of_id: null },
      { id: 2, name: 'HN源', type: 'hn_algolia' as const, url: 'https://hn.com/api', limit_count: 10, enabled: true, backup_of_id: null },
    ];
    const fetcherFor = async (source: { name: string }) => [
      source.name === 'HN源'
        ? { title: 'Anthropic 更新 Claude 使用政策', body: '摘要', source_url: `https://src.com/${source.name}` }
        : { title: `OpenAI 发布 GPT-6 完整评测`, body: '摘要', source_url: `https://src.com/${source.name}` },
    ];
    const detailCalls: string[] = [];
    const detailFetcherFor = (source: { name: string; type: string }) => {
      if (source.type === 'hn_algolia') return undefined;
      return async () => {
        detailCalls.push(source.name);
        return { body: '补抓全文，比摘要长得多。', coverUrl: 'https://img.com/x.jpg', bodyImages: [] };
      };
    };

    await runCrawl(pool, sources, fetcherFor, detailFetcherFor);

    expect(detailCalls).toEqual(['RSS源']);
    const rss = await pool.query<{ body: string }>(
      'SELECT body FROM contents WHERE source_url = $1',
      ['https://src.com/RSS源']
    );
    expect(rss.rows[0].body).toContain('补抓全文');
    const hn = await pool.query<{ body: string; cover_url: string | null }>(
      'SELECT body, cover_url FROM contents WHERE source_url = $1',
      ['https://src.com/HN源']
    );
    expect(hn.rows[0].body).toBe('摘要');
    expect(hn.rows[0].cover_url).toBeNull();
  });
});

describe('正文图片提取 extractArticleDetail', () => {
  it('按出现顺序提取正文图片，para 记录其前方正文段数（原位插图依据）', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const html = `
      <html><body><article>
        <p>第一段讲大模型技术的最新进展。</p>
        <img src="https://img.com/a.jpg">
        <p>第二段讲智能体的落地应用情况。</p>
        <p>第三段讲多模态能力的评测结果。</p>
        <img src="https://img.com/b.jpg">
      </article></body></html>`;
    const detail = extractArticleDetail(html);
    expect(detail.bodyImages).toEqual([
      { url: 'https://img.com/a.jpg', para: 1 },
      { url: 'https://img.com/b.jpg', para: 3 },
    ]);
    // 图片标记不得残留在正文中
    expect(detail.body).not.toContain('img.com');
    expect(detail.body).toContain('第二段讲智能体的落地应用情况。');
  });

  it('data: 与 javascript: 协议的图片不提取，正文图片为空', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(
      '<article><img src="data:image/png;base64,xxx"><img src="javascript:void(0)"><p>正文段落有标点。</p></article>'
    );
    expect(detail.bodyImages).toEqual([]);
  });

  it('追踪像素与小图标被过滤（favicon / 1x1 / tracking）', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(
      `<article>
        <img src="https://cdn.com/favicon.ico">
        <img src="https://stat.com/pixel.gif?w=1&h=1">
        <img src="https://stat.com/tracking.png">
        <img src="https://img.com/real.jpg">
        <p>正文段落有标点。</p>
      </article>`
    );
    expect(detail.bodyImages).toEqual([{ url: 'https://img.com/real.jpg', para: 0 }]);
  });

  it('相对路径图片以原文页地址为基准转绝对路径', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(
      '<article><p>正文段落有标点。</p><img src="/images/2026/ai.jpg"></article>',
      'https://news.site.com/posts/42'
    );
    expect(detail.bodyImages).toEqual([{ url: 'https://news.site.com/images/2026/ai.jpg', para: 1 }]);
  });

  it('同一图片 URL 去重，只保留首次出现（首图位于第一段之前，para 为 0）', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(
      `<article>
        <img src="https://img.com/same.jpg">
        <p>第一段讲大模型技术的最新进展。</p>
        <img src="https://img.com/same.jpg">
        <p>第二段讲智能体的落地应用情况。</p>
      </article>`
    );
    expect(detail.bodyImages).toEqual([{ url: 'https://img.com/same.jpg', para: 0 }]);
  });

  it('正文无图片时 bodyImages 为空数组', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    expect(extractArticleDetail('<article><p>纯文字正文段落。</p></article>').bodyImages).toEqual([]);
  });

  it('懒加载图片：data-original 优先于 src 占位图（IT之家型页面）', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(
      '<article><p>正文第一段讲 FSD 全球扩张进展。</p>' +
        '<img src="//img.ithome.com/images/v2/t.png" class="lazy" data-original="https://img.ithome.com/newsuploadfiles/2026/12/real.jpg?x-bce-process=image/format,f_auto">' +
        '<p>正文第二段补充更多细节。</p></article>'
    );
    expect(detail.bodyImages).toEqual([
      { url: 'https://img.ithome.com/newsuploadfiles/2026/12/real.jpg?x-bce-process=image/format,f_auto', para: 1 },
    ]);
  });

  it('懒加载图片：无 data-original 时读 data-src，协议相对路径转绝对', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(
      '<article><p>正文第一段完整保留标点。</p>' +
        '<img src="//img.site.com/images/v2/t.png" data-src="//img.site.com/photo/2026/pic.png"></article>',
      'https://www.site.com/article/1'
    );
    expect(detail.bodyImages).toEqual([{ url: 'https://img.site.com/photo/2026/pic.png', para: 1 }]);
  });

  it('src 为占位图且无懒加载属性时不提取（避免收集透明占位图）', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(
      '<article><img src="//img.ithome.com/images/v2/t.png" class="lazy"><p>正文段落有标点。</p></article>'
    );
    expect(detail.bodyImages).toEqual([]);
  });

  it('og:image 为懒加载占位图时封面拒绝，封面为空', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(
      '<meta property="og:image" content="https://img.ithome.com/images/v2/t.png">'
    );
    expect(detail.coverUrl).toBeNull();
  });

  it('表格转 Markdown 行：th/td 各成单元格、首行后插入分隔行、内联标签剥除保留文本', async () => {
    const { extractArticleDetail } = await import('../crawler/enrich');
    const detail = extractArticleDetail(
      `<article><p>正文先介绍各国开放情况。</p>
        <table><tbody>
          <tr class="firstRow"><td><strong>国家</strong></td><td><strong>开放时间</strong></td></tr>
          <tr><td>美国</td><td>2020 年 10 月</td></tr>
          <tr><td>中国</td><td>2025 年 2 月</td></tr>
        </tbody></table>
        <p>正文后续总结。</p></article>`
    );
    expect(detail.body).toContain('| 国家 | 开放时间 |');
    expect(detail.body).toContain('| --- | --- |');
    expect(detail.body).toContain('| 美国 | 2020 年 10 月 |');
    expect(detail.body).toContain('| 中国 | 2025 年 2 月 |');
    // 表格标签不得残留
    expect(detail.body).not.toContain('<table');
    expect(detail.body).not.toContain('<td');
    expect(detail.body).toContain('正文后续总结。');
  });

  it('fetchArticleDetail 补抓时同样携带正文图片，相对路径以原文页地址转绝对', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(
        new Response(
          '<article><p>第一段正文讲大模型进展。</p><img src="/img/rel.jpg"><p>第二段正文讲智能体落地。</p></article>',
          { status: 200 }
        )
      )) as typeof fetch;
    try {
      const { fetchArticleDetail } = await import('../crawler/enrich');
      const detail = await fetchArticleDetail('https://example.com/posts/9');
      expect(detail.bodyImages).toEqual([{ url: 'https://example.com/img/rel.jpg', para: 1 }]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('补抓写回：正文图片与封面优先级 ingestArticles 集成', () => {
  it('封面优先取正文第一张图，无正文图时回退 og:image；正文图片写入 body_images', async () => {
    const pool = getTestPool();
    const { ingestArticles } = await import('../crawler/ingest');
    const fakeFetcher = async () => [
      { title: 'Anthropic 发布 Claude 5 全系评测', body: '一句话摘要', source_url: 'https://news.com/img1' },
    ];
    const fakeDetail = async () => ({
      body: '这是补抓回来的完整全文，比摘要长得多。\n第二段正文。',
      coverUrl: 'https://img.com/og.jpg',
      bodyImages: [
        { url: 'https://img.com/first.jpg', para: 0 },
        { url: 'https://img.com/second.jpg', para: 1 },
      ],
    });

    await ingestArticles(pool, fakeFetcher, fakeDetail);

    const { rows } = await pool.query<{ cover_url: string | null; body_images: { url: string; para: number }[] | null }>(
      'SELECT cover_url, body_images FROM contents WHERE source_url = $1',
      ['https://news.com/img1']
    );
    expect(rows[0].cover_url).toBe('https://img.com/first.jpg');
    expect(rows[0].body_images).toEqual([
      { url: 'https://img.com/first.jpg', para: 0 },
      { url: 'https://img.com/second.jpg', para: 1 },
    ]);
  });

  it('无正文图时封面回退 og:image，body_images 为空数组', async () => {
    const pool = getTestPool();
    const { ingestArticles } = await import('../crawler/ingest');
    const fakeFetcher = async () => [
      { title: 'OpenAI 发布 GPT-7 推理模型', body: '一句话摘要', source_url: 'https://news.com/img2' },
    ];
    const fakeDetail = async () => ({
      body: '这是补抓回来的完整全文，比摘要长得多。',
      coverUrl: 'https://img.com/og-only.jpg',
      bodyImages: [],
    });

    await ingestArticles(pool, fakeFetcher, fakeDetail);

    const { rows } = await pool.query<{ cover_url: string | null; body_images: unknown[] | null }>(
      'SELECT cover_url, body_images FROM contents WHERE source_url = $1',
      ['https://news.com/img2']
    );
    expect(rows[0].cover_url).toBe('https://img.com/og-only.jpg');
    expect(rows[0].body_images).toEqual([]);
  });

  it('补抓正文比摘要短保留摘要时，不写入正文图片（段落序号与保留正文对不上），封面仍取正文第一张图', async () => {
    const pool = getTestPool();
    const { ingestArticles } = await import('../crawler/ingest');
    const longSummary = '这条源摘要本身已经足够长，作为正文保留不动。'.repeat(5);
    const fakeFetcher = async () => [
      { title: 'Google Gemini 3 发布会回顾', body: longSummary, source_url: 'https://news.com/img3' },
    ];
    const fakeDetail = async () => ({
      body: '短正文',
      coverUrl: 'https://img.com/og-3.jpg',
      bodyImages: [{ url: 'https://img.com/first-3.jpg', para: 0 }],
    });

    await ingestArticles(pool, fakeFetcher, fakeDetail);

    const { rows } = await pool.query<{ body: string; cover_url: string | null; body_images: unknown[] | null }>(
      'SELECT body, cover_url, body_images FROM contents WHERE source_url = $1',
      ['https://news.com/img3']
    );
    expect(rows[0].body).toBe(longSummary);
    expect(rows[0].body_images).toBeNull();
    expect(rows[0].cover_url).toBe('https://img.com/first-3.jpg');
  });
});
