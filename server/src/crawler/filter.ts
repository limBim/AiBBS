/** 抓取文章的原始形态：筛选前的最小字段集 */
export interface RawArticle {
  title: string;
  body: string;
  source_url: string;
  /** RSS 源自带的发布时间；缺省时入库用当前时间 */
  publish_at?: Date;
}

// 中文关键词做子串匹配；英文关键词做单词边界匹配（不区分大小写，避免 maintain 之类误伤）
// 强关键词：标题或摘要命中均视为 AI 相关
const CN_STRONG = ['人工智能', '大模型', '机器学习', '深度学习', '生成式', '智能体', 'AIGC', '具身智能', '多模态', '超级智能'];
const EN_STRONG = ['GPT', 'LLM', 'Claude', 'Gemini', 'DeepSeek', 'OpenAI', 'Anthropic', 'ChatGPT', 'Copilot', 'Midjourney', 'Sora'];
// 弱关键词：裸 "AI" 在标题里自带筛选压力、判定可靠；在摘要里是常见营销话术（"AI 功能"遍地都是），单独出现不作为命中依据
const EN_WEAK_TITLE_ONLY = ['AI'];

function matchCn(text: string, keywords: string[]): boolean {
  return keywords.some(k => text.includes(k));
}

function matchEn(text: string, keywords: string[]): boolean {
  return keywords.some(k => new RegExp(`\\b${k}\\b`, 'i').test(text));
}

function matchKeywords(text: string, cn: string[], en: string[]): boolean {
  return matchCn(text, cn) || matchEn(text, en);
}

/** 标题判定：任意关键词（含裸 AI）命中即算 AI 相关 */
function matchesTitle(title: string): boolean {
  return matchKeywords(title, CN_STRONG, [...EN_STRONG, ...EN_WEAK_TITLE_ONLY]);
}

/** 摘要/正文判定：仅强关键词命中才算，裸 AI 不计 */
function matchesSummary(body: string): boolean {
  return matchKeywords(body, CN_STRONG, EN_STRONG);
}

/** 筛选：只保留与 AI 相关的文章（标题命中任意关键词，或摘要命中强关键词） */
export function filterAiArticles(articles: RawArticle[]): RawArticle[] {
  return articles.filter(a => matchesTitle(a.title) || matchesSummary(a.body));
}

// 标题党词表：情绪煽动/悬念钩子类话术
const CLICKBAIT_RE = /震惊|惊呆|竟然|居然|细思极恐|太可怕|不看后悔|删前速看|转疯|史上最|99%的人|全网爆|疯传/;
// 促销导购词：消费导购资讯不属于 AI 资讯（含 AI 硬件带货），命中即过滤
const PROMO_RE = /开售|售价|国补|券后|秒杀|立减|到手价|包邮|预售|售\s*\d+(\.\d+)?\s*元|限时.{0,8}\d+\s*元/;
// 低信息量阈值：标题过短且无实质摘要的条目（两条同时满足才杀，聚合站短摘要有详情补抓兜底不受影响）
const LOW_INFO_TITLE_MIN = 10;
const LOW_INFO_BODY_MIN = 50;

/** 垃圾过滤：剔除标题党、促销导购与低信息量条目（先于 AI 相关性过滤执行，促销词优先级最高） */
export function filterJunkArticles(articles: RawArticle[]): RawArticle[] {
  return articles.filter(a => {
    if (CLICKBAIT_RE.test(a.title) || PROMO_RE.test(a.title)) return false;
    return !(a.body.trim().length < LOW_INFO_BODY_MIN && a.title.trim().length < LOW_INFO_TITLE_MIN);
  });
}

/** 时间窗：发布时间早于 48 小时的旧文丢弃（RSS 源常残留数天前的条目） */
const STALE_WINDOW_HOURS = 48;

/** 时间窗过滤：publish_at 早于 48 小时的条目剔除；无发布时间的保留（入库时以当前时间兜底） */
export function filterStaleArticles(articles: RawArticle[], now: Date = new Date()): RawArticle[] {
  const threshold = now.getTime() - STALE_WINDOW_HOURS * 3600 * 1000;
  return articles.filter(a => a.publish_at === undefined || a.publish_at.getTime() >= threshold);
}
