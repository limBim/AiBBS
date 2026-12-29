import { type RawArticle } from './filter';
import { extractHnArticles } from './hn';
import { parseRssXml } from './rss';
import { parseAihotCards } from './html';

/** crawl_sources 表行 */
export interface CrawlSource {
  /** pg 对 bigint 列返回字符串，对 integer 列返回数字 */
  id: number | string;
  name: string;
  type: 'hn_algolia' | 'rss' | 'html';
  url: string;
  limit_count: number;
  enabled: boolean;
  /** 备份源指向的主源 id（为空表示不是备份源） */
  backup_of_id: number | null;
}

/** RSSHub 官方公共实例限流/不稳定时的备用实例 */
const RSSHUB_PRIMARY = 'https://rsshub.app/';
const RSSHUB_FALLBACK = 'https://rsshub.bestblogs.dev/';

/** 浏览器 UA：官方源（openai.com 等）对非浏览器 UA 常拒绝响应 */
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

/** 单次源请求超时（毫秒）：挂起的连接不能拖死整轮抓取 */
export const SOURCE_FETCH_TIMEOUT_MS = 15000;

/** 按源类型分派抓取：请求源 URL → 按类型解析 → 截取源配置条数上限 */
export async function fetchArticlesFromSource(
  source: CrawlSource,
  timeoutMs: number = SOURCE_FETCH_TIMEOUT_MS
): Promise<RawArticle[]> {
  try {
    return await fetchAndParse(source, source.url, timeoutMs);
  } catch (err) {
    // RSSHub 官方实例（rsshub.app）抓取失败时换备用公共实例重试一次，失败日志不静默
    if (source.type === 'rss' && source.url.startsWith(RSSHUB_PRIMARY)) {
      const fallbackUrl = RSSHUB_FALLBACK + source.url.slice(RSSHUB_PRIMARY.length);
      console.error(
        `源「${source.name}」官方实例抓取失败（${err instanceof Error ? err.message : err}），改用备用实例重试: ${fallbackUrl}`
      );
      return await fetchAndParse(source, fallbackUrl, timeoutMs);
    }
    throw err;
  }
}

/** 请求源地址并按类型解析 */
async function fetchAndParse(source: CrawlSource, url: string, timeoutMs: number): Promise<RawArticle[]> {
  const res = await fetch(url, {
    headers: { 'user-agent': BROWSER_UA },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`源「${source.name}」响应异常: HTTP ${res.status}`);
  }
  const raw = await res.text();
  if (source.type === 'rss') {
    return (await parseRssXml(raw)).slice(0, source.limit_count);
  }
  if (source.type === 'html') {
    return parseAihotCards(raw).slice(0, source.limit_count);
  }
  return extractHnArticles(JSON.parse(raw)).slice(0, source.limit_count);
}
