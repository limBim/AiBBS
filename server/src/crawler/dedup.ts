/** 同事件跨源去重：标题相似度判定 + 聚合站版本优先保留 */

/** 标题相似度阈值：实测真实同事件对最低 0.306、非同事件对最高 0.163，取 0.30 两侧余量充足 */
export const DUP_THRESHOLD = 0.3;

/** AI 聚合/垂直站域名：同事件双源报道时优先保留这些源的版本（标题更聚焦 AI 视角） */
const AGGREGATOR_DOMAINS = ['aihot.news', 'qbitai.com', 'bestblogs.dev', 'aiguanchao.com', 'juejin.cn'];

/** 标题归一化：去标点/符号/空白、转小写，消除双源标题的格式差异 */
export function normalizeTitle(title: string): string {
  return (title ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

/** 字符 bigram Jaccard 相似度（中文友好：无需分词，连续二字组重叠度） */
export function titleSimilarity(a: string, b: string): number {
  const grams = (s: string) => {
    const set = new Set<string>();
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
    return set;
  };
  const A = grams(normalizeTitle(a));
  const B = grams(normalizeTitle(b));
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}

/** 在已有标题列表中查找与给定标题同事件的重复项，返回首个相似度超阈值的标题（无则 null） */
export function findDuplicateTitle(title: string, existing: string[]): string | null {
  for (const candidate of existing) {
    if (titleSimilarity(title, candidate) >= DUP_THRESHOLD) return candidate;
  }
  return null;
}

/** 从 URL 提取域名（小写，去 www 前缀） */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** URL 是否指向聚合/垂直站（管线据此让聚合站候选先行入库） */
export function isAggregatorUrl(url: string): boolean {
  return AGGREGATOR_DOMAINS.includes(domainOf(url));
}

/** 同事件双版本裁决：返回应保留一方的标识；聚合站版本胜出，双方同级时保留先到者（'a'） */
export function preferAggregatorWinner(aUrl: string, bUrl: string): 'a' | 'b' {
  if (isAggregatorUrl(bUrl) && !isAggregatorUrl(aUrl)) return 'b';
  return 'a';
}
