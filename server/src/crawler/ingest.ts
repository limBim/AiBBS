import { type Pool } from 'pg';
import { type RawArticle, filterAiArticles, filterJunkArticles, filterStaleArticles } from './filter';
import { fetchArticlesFromSource, type CrawlSource } from './sources';
import { fetchArticleDetail, type ArticleDetail } from './enrich';
import { findDuplicateTitle, isAggregatorUrl } from './dedup';
import { buildLlmScorerFromEnv, type LlmScorer } from './llm';

/** 一次抓取的统计结果 */
export interface IngestStats {
  /** 抓取到的原始文章数 */
  fetched: number;
  /** 新入库数（published） */
  inserted: number;
  /** 因 source_url 已存在被跳过数 */
  skipped: number;
  /** 单条入库失败数（脏数据跳过，不阻断其余文章） */
  failed: number;
  /** 被垃圾过滤（标题党/促销/低信息量）剔除数 */
  junk_filtered: number;
  /** 被 AI 相关性过滤剔除数 */
  ai_filtered: number;
  /** 被同事件标题去重剔除数 */
  dup_filtered: number;
  /** 发布时间超过 48 小时被时间窗剔除数 */
  stale_filtered: number;
}

/** 详情补抓函数：给定原文页地址返回全文与封面（失败由入库流程统一容错） */
export type DetailFetcher = (sourceUrl: string) => Promise<ArticleDetail>;

/** 按源类型决定是否补抓：RSS/HTML 源的原文页有全文价值，HN API 源跳过 */
export function defaultDetailFetcherFor(source: CrawlSource): DetailFetcher | undefined {
  return source.type === 'hn_algolia' ? undefined : fetchArticleDetail;
}

/** 同事件去重比对的数据库回溯窗口：近 7 天已发布文章（跨天重复报道也拦截） */
const RECENT_DEDUP_DAYS = 7;

function emptyStats(): IngestStats {
  return {
    fetched: 0,
    inserted: 0,
    skipped: 0,
    failed: 0,
    junk_filtered: 0,
    ai_filtered: 0,
    dup_filtered: 0,
    stale_filtered: 0,
  };
}

/** 过滤后的候选文章（携带来源名以便统计归属） */
interface Candidate {
  article: RawArticle;
  sourceName: string;
}

interface SourceWork {
  source: CrawlSource;
  articles: RawArticle[];
}

/** 过滤闸（时间窗 → 垃圾）：丢弃计数归属对应源，返回存活候选 */
function preFilter(articles: RawArticle[], sourceName: string, statsMap: Map<string, IngestStats>): Candidate[] {
  const stats = statsMap.get(sourceName) as IngestStats;
  const fresh = filterStaleArticles(articles);
  stats.stale_filtered += articles.length - fresh.length;
  const notJunk = filterJunkArticles(fresh);
  stats.junk_filtered += fresh.length - notJunk.length;
  return notJunk.map(article => ({ article, sourceName }));
}

/** AI 相关性判定：有打分器时 LLM 打分为主判（可捞回关键词漏网条目）；打分失败或无配置时回退关键词判定 */
async function relevanceFilter(
  candidates: Candidate[],
  sourceName: string,
  statsMap: Map<string, IngestStats>,
  scorer: LlmScorer | undefined
): Promise<Candidate[]> {
  const stats = statsMap.get(sourceName) as IngestStats;
  if (scorer) {
    try {
      const kept = await scorer(candidates.map(c => c.article));
      stats.ai_filtered += candidates.length - kept.length;
      const keptUrls = new Set(kept.map(a => a.source_url));
      return candidates.filter(c => keptUrls.has(c.article.source_url));
    } catch (err) {
      console.error(`LLM 打分失败，回退关键词判定 [${sourceName}]: ${err instanceof Error ? err.message : err}`);
    }
  }
  const relevant = filterAiArticles(candidates.map(c => c.article));
  stats.ai_filtered += candidates.length - relevant.length;
  const relevantUrls = new Set(relevant.map(a => a.source_url));
  return candidates.filter(c => relevantUrls.has(c.article.source_url));
}

/** 近 7 天已发布新闻标题，参与同事件去重比对 */
async function loadRecentTitles(pool: Pool): Promise<string[]> {
  const { rows } = await pool.query<{ title: string }>(
    `SELECT title FROM contents
     WHERE type = 'news' AND status = 'published'
       AND publish_at >= now() - make_interval(days => $1::int)`,
    [RECENT_DEDUP_DAYS]
  );
  return rows.map(r => r.title);
}

async function insertArticle(pool: Pool, article: RawArticle): Promise<number | string> {
  const result = await pool.query(
    `INSERT INTO contents (type, title, body, source_url, status, publish_at)
     VALUES ('news', $1, $2, $3, 'published', COALESCE($4, now())) RETURNING id`,
    [article.title, article.body, article.source_url, article.publish_at ?? null]
  );
  return (result.rows[0] as { id: number | string }).id;
}

/** 单源抓取录入（兼容入口）：走 runCrawl 同一管线，仅一个源 */
export async function ingestArticles(
  pool: Pool,
  fetcher: () => Promise<RawArticle[]>,
  detailFetcher?: DetailFetcher
): Promise<IngestStats> {
  const fakeSource: CrawlSource = {
    id: 0,
    name: '__single__',
    type: 'rss',
    url: '',
    limit_count: 1000,
    enabled: true,
    backup_of_id: null,
  };
  const results = await runCrawl(pool, [fakeSource], fetcher, () => detailFetcher ?? undefined);
  const r = results[0];
  return {
    fetched: r.fetched,
    inserted: r.inserted,
    skipped: r.skipped,
    failed: r.failed,
    junk_filtered: r.junk_filtered,
    ai_filtered: r.ai_filtered,
    dup_filtered: r.dup_filtered,
    stale_filtered: r.stale_filtered,
  };
}

/** 单源抓取结果（含源名与可能的失败信息） */
export interface SourceCrawlStats extends IngestStats {
  source: string;
  error?: string;
  /** 备份源被跳过时的说明 */
  note?: string;
}

/** 源抓取函数：按源配置请求并解析为文章列表 */
export type FetcherFor = (source: CrawlSource) => Promise<RawArticle[]>;

/** 多源抓取主流程：
 *  阶段一：主源（backup_of_id 为空）并行抓取，备份源按主源结果决定跳过或抓取（只抓取不入库）；
 *  阶段二：垃圾过滤 → AI 相关过滤 → 同事件标题去重 → source_url 去重 → 入库；
 *          聚合站候选先行入库，保证同事件多源报道保留聚合站版本；
 *  阶段三：详情补抓（按源注入 detailFetcher）；单条失败不阻断其余文章 */
export async function runCrawl(
  pool: Pool,
  sources: CrawlSource[],
  fetcherFor: FetcherFor = fetchArticlesFromSource,
  detailFetcherFor: (source: CrawlSource) => DetailFetcher | undefined = defaultDetailFetcherFor,
  scorer: LlmScorer | undefined = buildLlmScorerFromEnv(process.env)
): Promise<SourceCrawlStats[]> {
  const statsMap = new Map<string, IngestStats>();
  const errors = new Map<string, string>();
  const notes = new Map<string, string>();
  const fetchedByName = new Map<string, RawArticle[] | Error>();
  const detailFetcherByName = new Map<string, DetailFetcher | undefined>();

  // 阶段一：主源并行抓取
  const mains = sources.filter(s => s.backup_of_id == null);
  await Promise.all(
    mains.map(async s => {
      detailFetcherByName.set(s.name, detailFetcherFor(s));
      try {
        fetchedByName.set(s.name, await fetcherFor(s));
      } catch (err) {
        fetchedByName.set(s.name, err instanceof Error ? err : new Error('未知错误'));
      }
    })
  );

  // 阶段二：备份源决策——主源本轮成功（无错误且抓到内容）则跳过
  const backups = sources.filter(s => s.backup_of_id != null);
  await Promise.all(
    backups.map(async s => {
      detailFetcherByName.set(s.name, detailFetcherFor(s));
      // pg 对 bigint(id) 返回字符串、integer(backup_of_id) 返回数字，统一转字符串比较
      const mainName = sources.find(x => String(x.id) === String(s.backup_of_id))?.name;
      const mainResult = mainName ? fetchedByName.get(mainName) : undefined;
      if (mainName && mainResult instanceof Array && mainResult.length > 0) {
        notes.set(s.name, `主源「${mainName}」本轮抓取正常，备份源跳过`);
        return;
      }
      try {
        fetchedByName.set(s.name, await fetcherFor(s));
      } catch (err) {
        fetchedByName.set(s.name, err instanceof Error ? err : new Error('未知错误'));
      }
    })
  );

  // 统计归集：按源配置顺序组装，保证输出顺序稳定
  const works: SourceWork[] = [];
  for (const s of sources) {
    statsMap.set(s.name, emptyStats());
    const result = fetchedByName.get(s.name);
    if (result === undefined) continue; // 备份源被跳过，未发起请求
    if (result instanceof Error) {
      errors.set(s.name, result.message);
      continue;
    }
    statsMap.get(s.name)!.fetched = result.length;
    if (result.length > 0) works.push({ source: s, articles: result });
  }

  // 阶段三：过滤（时间窗→垃圾）→ AI 相关性判定（LLM 打分为主，失败回退关键词；各源并行）→ 去重 → 入库
  const preFiltered = works.map(w => ({
    sourceName: w.source.name,
    candidates: preFilter(w.articles, w.source.name, statsMap),
  }));
  const filteredGroups = await Promise.all(
    preFiltered.map(({ sourceName, candidates }) => relevanceFilter(candidates, sourceName, statsMap, scorer))
  );
  const candidates = filteredGroups.flat();
  // 聚合站候选先行入库：同事件双源报道时后到的非聚合站版本会被去重剔除
  const ordered = [
    ...candidates.filter(c => isAggregatorUrl(c.article.source_url)),
    ...candidates.filter(c => !isAggregatorUrl(c.article.source_url)),
  ];

  const keptTitles = await loadRecentTitles(pool);
  const seenUrls = new Set<string>();
  if (ordered.length > 0) {
    const existing = await pool.query(
      'SELECT source_url FROM contents WHERE source_url = ANY($1)',
      [ordered.map(c => c.article.source_url)]
    );
    for (const row of existing.rows as { source_url: string }[]) seenUrls.add(row.source_url);
  }

  const insertedAll: { id: number | string; article: RawArticle; sourceName: string }[] = [];
  for (const c of ordered) {
    const stats = statsMap.get(c.sourceName) as IngestStats;
    if (findDuplicateTitle(c.article.title, keptTitles) !== null) {
      stats.dup_filtered++;
      continue;
    }
    if (seenUrls.has(c.article.source_url)) {
      stats.skipped++;
      continue;
    }
    try {
      const id = await insertArticle(pool, c.article);
      insertedAll.push({ id, article: c.article, sourceName: c.sourceName });
    } catch (err) {
      // 单条脏数据跳过并计数，不让整批入库失败
      console.error(
        `入库失败（已跳过）[${c.article.title}]: ${err instanceof Error ? err.message : err}`
      );
      stats.failed++;
      continue;
    }
    seenUrls.add(c.article.source_url);
    keptTitles.push(c.article.title);
    stats.inserted++;
  }

  // 阶段四：详情补抓，逐条失败只记日志，不影响其余与统计口径
  await Promise.all(
    insertedAll.map(async ({ id, article, sourceName }) => {
      const detailFetcher = detailFetcherByName.get(sourceName);
      if (!detailFetcher) return;
      try {
        const detail = await detailFetcher(article.source_url);
        // 提取全文比入库摘要更长才替换正文，避免异常页面用短文本回退正文质量
        const body = detail.body.length > article.body.length ? detail.body : article.body;
        // 封面优先取正文第一张图（og:image 常误取站点 logo），无正文图回退 og:image；
        // 正文图片仅在正文被替换时落库（para 序号与保留正文对得上），摘要保留时置空
        await pool.query(
          'UPDATE contents SET body = $1, cover_url = $2, body_images = $3 WHERE id = $4',
          [
            body,
            detail.bodyImages.length > 0 ? detail.bodyImages[0].url : detail.coverUrl,
            body === detail.body ? JSON.stringify(detail.bodyImages) : null,
            id,
          ]
        );
      } catch (err) {
        console.error(
          `详情补抓失败（保留摘要）[${article.source_url}]: ${err instanceof Error ? err.message : err}`
        );
      }
    })
  );

  // 按源配置原顺序输出
  return sources.map(s => {
    const base = statsMap.get(s.name) as IngestStats;
    return {
      source: s.name,
      ...base,
      ...(errors.has(s.name) ? { error: errors.get(s.name) } : {}),
      ...(notes.has(s.name) ? { note: notes.get(s.name) } : {}),
    };
  });
}

/** 抓取历史入库：每轮一条，逐源明细存 JSONB（迁移 009）；手动与定时抓取共用 */
export async function saveCrawlHistory(
  pool: Pool,
  startedAt: Date,
  elapsedSeconds: number,
  results: SourceCrawlStats[]
): Promise<void> {
  await pool.query(
    'INSERT INTO crawl_history (started_at, elapsed_seconds, results) VALUES ($1, $2, $3)',
    [startedAt, elapsedSeconds, JSON.stringify(results)]
  );
}
