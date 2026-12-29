import { type RawArticle } from './filter';

/** HN Algolia 命中条目的最小字段集 */
interface HnHit {
  title?: unknown;
  url?: unknown;
  story_text?: unknown;
}

/** HTML 转纯文本：标签换空格 + 解码实体 + 压缩空白（HN story_text 是 HTML 片段，直接入库会乱码） */
export function htmlToText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 解析：提取标题/正文/链接字段，无链接条目（Ask HN 等）过滤掉 */
export function extractHnArticles(payload: unknown): RawArticle[] {
  const hits =
    typeof payload === 'object' && payload !== null && 'hits' in payload
      ? ((payload as { hits: unknown }).hits as HnHit[])
      : [];
  if (!Array.isArray(hits)) return [];
  const articles: RawArticle[] = [];
  for (const hit of hits) {
    if (typeof hit.url !== 'string' || hit.url.length === 0) continue;
    if (typeof hit.title !== 'string' || hit.title.trim().length === 0) continue;
    articles.push({
      title: hit.title,
      body: typeof hit.story_text === 'string' ? htmlToText(hit.story_text) : '',
      source_url: hit.url,
    });
  }
  return articles;
}
