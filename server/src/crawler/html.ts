import { type RawArticle } from './filter';

/** AIHOT（aihot.news）卡片解析：按 <li data-card-key> 分块提取标题/链接/推荐理由/来源标签 */
export function parseAihotCards(html: string): RawArticle[] {
  const articles: RawArticle[] = [];
  const blocks = html.split('<li data-card-key');
  for (const block of blocks.slice(1)) {
    // 剥离 React 水合注释（<!-- -->），避免打断文本提取
    const clean = block.replace(/<!--[\s\S]*?-->/g, '');
    // 卡片链接是 /items/{id} 或 /story/{uuid}
    const anchor = /<a[^>]+href="(\/(?:items|story)\/[0-9a-zA-Z][^"]*)"/.exec(clean);
    if (!anchor) continue;
    // 标题：line-clamp-1/2 段，排除 text-note 推荐理由段（主卡标题是 line-clamp-2）
    const title = /line-clamp-[12](?![^"]*text-note)[^>]*>\s*([^<]{2,300}?)\s*</.exec(clean)?.[1];
    if (!title) continue;
    const reason = /text-note[^>]*>\s*([^<]+?)\s*</.exec(clean)?.[1] ?? '';
    // 来源标签是含中文顿号分隔的 title 属性（"来源A、来源B、…"）
    const sources = /title="([^"]*、[^"]*)"/.exec(clean)?.[1]?.trim() ?? '';
    const reasonText = reason.replace(/^推荐理由[:：]\s*/, '');
    const body = sources ? `${reasonText}（来源：${sources}）` : reasonText;
    articles.push({
      title: title.trim(),
      body,
      source_url: `https://aihot.news${anchor[1]}`,
    });
  }
  return articles;
}
