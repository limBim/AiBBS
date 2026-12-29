import Parser from 'rss-parser';
import { type RawArticle } from './filter';

const parser = new Parser();

/** 解析 RSS/Atom XML：映射 title/link/pubDate/contentSnippet，缺标题或链接的条目过滤 */
export async function parseRssXml(xml: string): Promise<RawArticle[]> {
  const feed = await parser.parseString(xml);
  const articles: RawArticle[] = [];
  for (const item of feed.items) {
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const link = typeof item.link === 'string' ? item.link.trim() : '';
    if (title.length === 0 || link.length === 0) continue;
    articles.push({
      title,
      body: typeof item.contentSnippet === 'string' ? item.contentSnippet : '',
      source_url: link,
      publish_at: parsePubDate(item.pubDate),
    });
  }
  return articles;
}

/** pubDate 容错解析：缺失或格式非法时返回 undefined（入库用抓取时间兜底） */
function parsePubDate(value: unknown): Date | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
