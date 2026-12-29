/** 详情补抓：新文章入库后抓原文页，提取全文正文与 og:image 封面 */

/** 单源详情请求超时（毫秒）：原文页挂起不能拖死整轮补抓 */
export const DETAIL_FETCH_TIMEOUT_MS = 15000;

/** 正文图片：para 为图片前方正文段数（前端按序号原位插图） */
export interface BodyImage {
  url: string;
  para: number;
}

/** 提取结果：全文纯文本 + 封面地址 + 正文图片列表（均可能为空） */
export interface ArticleDetail {
  body: string;
  coverUrl: string | null;
  bodyImages: BodyImage[];
}

/** 正文长度上限：异常超大页面截断，避免脏数据撑爆正文列 */
const MAX_BODY_LENGTH = 100000;

/** 从原文页 HTML 提取全文、og:image 封面与正文图片（baseUrl 用于相对路径图片转绝对） */
export function extractArticleDetail(html: string, baseUrl?: string): ArticleDetail {
  const { text, images } = extractBodyText(html, baseUrl);
  return { body: text, coverUrl: extractOgImage(html), bodyImages: images };
}

/** bestblogs 文章地址：正文为客户端异步加载（SSR 只有摘要），需走官方内容接口（www 可省略） */
const BESTBLOGS_ARTICLE_RE = /^https?:\/\/(?:www\.)?bestblogs\.dev\/article\/([a-zA-Z0-9_-]+)/;

/** 抓原文页并提取（请求失败抛错，由上层统一容错跳过） */
export async function fetchArticleDetail(
  url: string,
  timeoutMs: number = DETAIL_FETCH_TIMEOUT_MS
): Promise<ArticleDetail> {
  const bestblogs = BESTBLOGS_ARTICLE_RE.exec(url);
  if (bestblogs) {
    return fetchBestblogsDetail(url, bestblogs[1], timeoutMs);
  }
  const html = await fetchPageHtml(url, timeoutMs);
  return extractArticleDetail(html, url);
}

/** bestblogs 专用：正文取内容接口 displayDocument，封面取页面 og:image，两者并行互不阻断 */
async function fetchBestblogsDetail(
  pageUrl: string,
  id: string,
  timeoutMs: number
): Promise<ArticleDetail> {
  const [contentResult, pageResult] = await Promise.allSettled([
    fetchBestblogsContentBody(id, pageUrl, timeoutMs),
    extractArticleDetail(await fetchPageHtml(pageUrl, timeoutMs), pageUrl),
  ]);
  // 正文优先内容接口；接口失败回退页面可见文本（仅摘要，正文质量守卫在入库侧兜底）
  const contentOk =
    contentResult.status === 'fulfilled' && contentResult.value.text.length > 0;
  const bodyInfo = contentOk
    ? contentResult.value
    : pageResult.status === 'fulfilled'
      ? { text: pageResult.value.body, images: pageResult.value.bodyImages }
      : { text: '', images: [] };
  if (bodyInfo.text.length === 0) {
    throw new Error('bestblogs 正文与页面均提取失败');
  }
  return {
    body: bodyInfo.text,
    coverUrl: pageResult.status === 'fulfilled' ? pageResult.value.coverUrl : null,
    bodyImages: bodyInfo.images,
  };
}

/** 请求 bestblogs 内容接口并提取 displayDocument 全文纯文本与正文图片 */
async function fetchBestblogsContentBody(
  id: string,
  pageUrl: string,
  timeoutMs: number
): Promise<BodyExtraction> {
  const api = `https://www.bestblogs.dev/api/proxy/resources/${id}/content?language=zh`;
  const res = await fetch(api, {
    headers: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`bestblogs 内容接口响应异常: HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    data?: { contentData?: { displayDocument?: unknown } };
  };
  const doc = payload.data?.contentData?.displayDocument;
  if (typeof doc !== 'string' || doc.length === 0) {
    throw new Error('bestblogs 内容接口未返回 displayDocument');
  }
  return extractBodyText(doc, pageUrl);
}

/** 请求页面并返回原始 HTML（accept-language 偏中文，避免多语言站点返回英文变体） */
async function fetchPageHtml(url: string, timeoutMs: number): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'accept-language': 'zh-CN,zh;q=0.9',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`原文页响应异常: HTTP ${res.status}`);
  }
  return res.text();
}

/** 提取 og:image：兼容 property/content 两种属性顺序；只接受 http(s) 直链，拒绝懒加载占位图 */
function extractOgImage(html: string): string | null {
  const patterns = [
    /<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i,
    /<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i,
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    if (m && /^https?:\/\//i.test(m[1]) && !PLACEHOLDER_IMG_RE.test(m[1])) return m[1];
  }
  return null;
}

/** 表格块（<table>…</table>）整体，含 tbody 嵌套 */
const TABLE_RE = /<table[\s\S]*?<\/table>/gi;
const TR_RE = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
const CELL_RE = /<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi;

/** 表格转 Markdown 行：每行 `| a | b |`，首行后插入 `| --- |` 分隔行，单元格剥内联标签并转义竖线 */
function tableToMarkdown(scope: string): string {
  return scope.replace(TABLE_RE, table => {
    const rows: string[] = [];
    for (const tr of table.matchAll(TR_RE)) {
      const cells: string[] = [];
      for (const cell of tr[1].matchAll(CELL_RE)) {
        const text = cell[1]
          .replace(/<[^>]*>/g, '')
          .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
          .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
          .replace(/&quot;/g, '"')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .trim()
          .replace(/\|/g, '\\|');
        cells.push(text);
      }
      if (cells.length > 0) rows.push(`| ${cells.join(' | ')} |`);
    }
    if (rows.length === 0) return '';
    const divider = `| ${rows[0].split('|').slice(1, -1).map(() => '---').join(' | ')} |`;
    return `\n${[rows[0], divider, ...rows.slice(1)].join('\n')}\n`;
  });
}

/** 主内容容器定位：class/id 命中这些关键词的容器按文本量择优（IT之家 post_content、量子位 article 等） */
const MAIN_CONTENT_RE =
  /<(?:div|article|section)[^>]*(?:class|id)="[^"]*(?:post[_-]?content|paragraph|article[_-]?body|article[_-]?content|article|rich[_-]?text|post[_-]?text)[^"]*"[^>]*>/gi;

/** 噪音容器关键词：class/id 命中即整块移除（导航/菜单/页脚/评论/推荐/版权等） */
const NOISE_CONTAINER_RE =
  /<(?:nav|header|footer|aside|form|div|section|ul)[^>]*(?:class|id)="[^"]*(?:nav|menu|header|footer|sidebar|comment|related|recommend|copyright|breadcrumb|banner|advert|social|share|crumb|keyword|app[_-]?download|toolbar)[^"]*"[^>]*>[\s\S]*?<\/(?:nav|header|footer|aside|form|div|section|ul)>/gi;

/** 语义噪音标签：无论 class 名如何都整块移除 */
const SEMANTIC_NOISE_RE = /<(?:nav|header|footer|aside|form)[\s\S]*?<\/(?:nav|header|footer|aside|form)>/gi;

/** 尾部锚点：行中出现这些营销/互动/版权词即从锚点处截断（锚点可能在行中而非行首） */
const TAIL_ANCHOR_RE =
  /(?:广告声明|相关文章|相关阅读|相关推荐|免责声明|版权所有|我要纠错|投诉|责任编辑|扫码|关注公众号|本文转载|声明：)/;

/** 提取正文纯文本：主内容容器定位 → 噪音剥离 → article/body 回退 → 尾部锚点截断；
 *  提取范围内 img 转为行标记，随文本流程走完后再拆分为正文图片列表（para 与正文行对齐） */
function extractBodyText(html: string, baseUrl?: string): BodyExtraction {
  // React 水合注释会打断文本提取，先剥离全部 HTML 注释与脚本样式
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '');

  // 第一级：主内容容器择优（命中即甩掉头尾全站噪音）
  const containerText = pickMainContentText(cleaned, baseUrl);

  // 第二级：容器未命中则走 article/body 回退，但先剥离语义噪音标签与噪音容器
  const fallbackText = containerText === null ? extractFallbackText(cleaned, baseUrl) : null;

  const raw = containerText ?? fallbackText;
  if (raw === null) return { text: '', images: [] };
  // 先截尾部锚点（标记行不受影响），再拆出图片使 para 与最终正文行对齐
  const { body, images } = splitBodyImages(trimTailAnchors(raw));
  return { text: body.slice(0, MAX_BODY_LENGTH), images };
}

/** 正文提取中间结果（text 含未拆分的图片行标记） */
interface BodyExtraction {
  text: string;
  images: BodyImage[];
}

/** img 标签整体（属性顺序无关，取其中 src） */
const IMG_TAG_RE = /<img\b[^>]*>/gi;
const IMG_SRC_RE = /\ssrc=["']([^"']+)["']/i;
/** 懒加载真实地址属性：IT之家 data-original、通用 data-src，优先级高于占位 src */
const IMG_DATA_ORIGINAL_RE = /\sdata-original=["']([^"']+)["']/i;
const IMG_DATA_SRC_RE = /\sdata-src=["']([^"']+)["']/i;
/** 图片行标记（hoist 后以独立行存在于文本流中，拆分阶段移除） */
const IMG_MARKER_RE = /^__IMG__(.+)__EIMG__$/;

/** 垃圾图片：小图标/追踪像素（favicon、统计像素、占位图），按路径与查询串判定 */
const JUNK_IMG_RE = /favicon|tracking|pixel|1x1|spacer|blank\.gif/i;
/** 懒加载占位图（如 IT之家 img.ithome.com/images/v2/t.png 透明图）：src 指向它即无有效内容 */
const PLACEHOLDER_IMG_RE = /\/images\/v2\/t\.png(?:$|\?)/i;

/** 校验并解析图片地址：拒绝 data:/javascript:、垃圾图与懒加载占位图，相对路径以原文页地址转绝对 */
function resolveImageUrl(src: string, baseUrl?: string): string | null {
  if (/^(data|javascript):/i.test(src)) return null;
  let url: URL;
  try {
    url = new URL(src, baseUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (JUNK_IMG_RE.test(url.pathname) || JUNK_IMG_RE.test(url.search)) return null;
  if (PLACEHOLDER_IMG_RE.test(url.pathname)) return null;
  return url.href;
}

/** 从 img 标签取真实地址：懒加载属性 data-original > data-src 优先，其次 src */
function pickImgSrc(tag: string): string | null {
  return (
    IMG_DATA_ORIGINAL_RE.exec(tag)?.[1] ??
    IMG_DATA_SRC_RE.exec(tag)?.[1] ??
    IMG_SRC_RE.exec(tag)?.[1] ??
    null
  );
}

/** 把提取范围内的 img 标签提升为独立行标记（无效图片直接移除），标记在 blockToText 剥标签后仍存活 */
function hoistImages(scope: string, baseUrl?: string): string {
  return scope.replace(IMG_TAG_RE, tag => {
    const src = pickImgSrc(tag);
    const url = src ? resolveImageUrl(src, baseUrl) : null;
    return url ? `\n__IMG__${url}__EIMG__\n` : '';
  });
}

/** 拆分正文与图片：移除标记行，para 记为该图前方的正文行数；同 URL 去重保留首次出现 */
function splitBodyImages(text: string): { body: string; images: BodyImage[] } {
  const bodyLines: string[] = [];
  const images: BodyImage[] = [];
  const seen = new Set<string>();
  for (const line of text.split('\n')) {
    const m = IMG_MARKER_RE.exec(line.trim());
    if (m) {
      if (!seen.has(m[1])) {
        seen.add(m[1]);
        images.push({ url: m[1], para: bodyLines.length });
      }
      continue;
    }
    bodyLines.push(line);
  }
  return { body: bodyLines.join('\n'), images };
}

/** 在候选容器中取文本量最大的一块并提取纯文本；无候选或候选过短返回 null */
function pickMainContentText(html: string, baseUrl?: string): string | null {
  let best: string | null = null;
  let bestLength = 0;
  for (const m of html.matchAll(MAIN_CONTENT_RE)) {
    const start = m.index + m[0].length;
    const tag = m[0].startsWith('<div') ? 'div' : m[0].startsWith('<section') ? 'section' : 'article';
    const end = findContainerEnd(html, start, tag);
    if (end < 0) continue;
    // 容器内部也可能有分享/推荐等噪音区块，提取前同样剥离
    const inner = html.slice(start, end).replace(NOISE_CONTAINER_RE, '').replace(SEMANTIC_NOISE_RE, '');
    const text = blockToText(hoistImages(inner, baseUrl));
    if (text.length > bestLength) {
      best = text;
      bestLength = text.length;
    }
  }
  // 过短候选视为未命中（防止空容器误占正文位）
  return bestLength >= 50 ? best : null;
}

/** 深度感知闭合匹配：div 可多层嵌套，需按开闭标签计数找匹配闭合；article/section 直接找首个闭合 */
function findContainerEnd(html: string, start: number, tag: string): number {
  if (tag !== 'div') return html.indexOf(`</${tag}>`, start);
  const re = /<(\/?)div\b/gi;
  re.lastIndex = start;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    depth += m[1] === '/' ? -1 : 1;
    if (depth === 0) return m.index;
  }
  return -1;
}

/** 回退路径：剥离噪音标签/容器后按 article → body → 全文顺序提取 */
function extractFallbackText(html: string, baseUrl?: string): string | null {
  const denoised = html.replace(NOISE_CONTAINER_RE, '').replace(SEMANTIC_NOISE_RE, '');
  const article = /<article[^>]*>([\s\S]*?)<\/article>/i.exec(denoised);
  const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(denoised);
  const scope = (article ? article[1] : body ? body[1] : denoised).slice(0, 500000);
  const text = blockToText(hoistImages(scope, baseUrl));
  return text.length > 0 ? text : null;
}

/** 容器/块级 HTML 转纯文本：表格先转 Markdown 行，块级标签转换行保留段落，行级修剪头部短行噪音 */
function blockToText(scope: string): string {
  const text = tableToMarkdown(scope)
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|section)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(line => line.length > 0)
    // 头部修剪：回退路径下开头是导航/面包屑等无标点短行，丢弃直到遇到首个长行或带标点的行
    .filter((line, index, lines) => {
      if (index === 0) return true;
      const prev = lines[index - 1];
      // 仅当处于开头的短行连续区（前一行也属短行）时丢弃当前短行；Markdown 表格行不视为短行噪音
      const isShort = (s: string) => s.length < 15 && !/[。！？；：，]/.test(s) && !s.startsWith('|');
      return !(isShort(line) && (index === 1 ? isShort(lines[0]) : isShort(prev)));
    })
    .join('\n');
  return text;
}

/** 尾部锚点截断：命中锚点的行整行丢弃（导购/声明常与锚点同行），其后所有行丢弃；前 3 行命中视为站点框架残留，仅丢该行继续向后找真正的尾部锚点 */
function trimTailAnchors(text: string): string {
  const lines = text.split('\n');
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (TAIL_ANCHOR_RE.test(lines[i])) {
      if (i < 3) continue;
      return kept.join('\n').trim();
    }
    kept.push(lines[i]);
  }
  return kept.join('\n').trim();
}
