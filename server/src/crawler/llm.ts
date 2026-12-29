/** LLM 相关性打分：OpenAI 兼容 /chat/completions 协议（GLM 与 DeepSeek 通用），原生 fetch 无 npm 依赖 */
import { type RawArticle } from './filter';

/** LLM 服务配置（来自环境变量） */
export interface LlmConfig {
  apiUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** 每次请求打分的条目数 */
  batchSize: number;
}

/** 打分结果：保留（得分 ≥6）的文章列表 */
export interface LlmScoreResult {
  kept: RawArticle[];
}

/** 相关性及格线：与 AI 核心相关 ≥6 分保留 */
const SCORE_THRESHOLD = 6;

type FetchLike = (url: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

interface ChatCompletionResponse {
  choices?: { message?: { content?: string } }[];
}

/** 单批打分：请求 → 解析 → 按阈值过滤；任一环节失败抛错，由调用方回退关键词判定 */
async function scoreBatch(
  batch: RawArticle[],
  config: LlmConfig,
  fetchImpl: FetchLike,
  offset: number
): Promise<RawArticle[]> {
  const payload = batch.map((a, i) => ({ id: offset + i + 1, title: a.title, body: a.body.slice(0, 300) }));
  const res = await fetchImpl(config.apiUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
    signal: AbortSignal.timeout(config.timeoutMs),
    body: JSON.stringify({
      model: config.model,
      messages: [
        {
          role: 'system',
          content:
            '你是新闻相关性评审。对每条新闻标题+摘要打 0-10 的相关性分：与人工智能（AI 模型、AI 公司、AI 应用、AI 行业事件）核心相关 ≥6，仅偶然提及 AI 或与 AI 无关 <6。只输出 JSON：{"scores":[{"id":数字,"score":数字}]}，不要输出其他文字。',
        },
        { role: 'user', content: JSON.stringify(payload) },
      ],
      temperature: 0.1,
    }),
  });
  if (!res.ok) {
    throw new Error(`LLM HTTP ${res.status}`);
  }
  const data = (await res.json()) as ChatCompletionResponse;
  const content = data.choices?.[0]?.message?.content ?? '';
  // 兼容带 markdown 代码围栏的输出
  const jsonStr = content.replace(/```json|```/g, '').trim();
  let parsed: { scores?: { id: number; score: number }[] };
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new Error(`LLM 返回内容不是合法 JSON: ${content.slice(0, 120)}`);
  }
  const scoreById = new Map<number, number>();
  for (const s of parsed.scores ?? []) scoreById.set(s.id, s.score);
  return batch.filter((_, i) => (scoreById.get(offset + i + 1) ?? 0) >= SCORE_THRESHOLD);
}

/** 批量打分：按 batchSize 分批顺序请求，全部批次成功才返回完整保留列表，任一批失败抛错 */
export async function scoreWithLlm(
  articles: RawArticle[],
  config: LlmConfig,
  fetchImpl: FetchLike = fetch as unknown as FetchLike
): Promise<LlmScoreResult> {
  const kept: RawArticle[] = [];
  for (let i = 0; i < articles.length; i += config.batchSize) {
    const batch = articles.slice(i, i + config.batchSize);
    kept.push(...(await scoreBatch(batch, config, fetchImpl, i)));
  }
  return { kept };
}

/** 打分器：输入候选文章返回保留列表；失败时抛错由管线回退关键词判定 */
export type LlmScorer = (articles: RawArticle[]) => Promise<RawArticle[]>;

/** 从环境变量构建打分器；未配置 LLM_API_KEY 时返回 undefined（管线走关键词判定） */
export function buildLlmScorerFromEnv(env: NodeJS.ProcessEnv): LlmScorer | undefined {
  const apiKey = env.LLM_API_KEY;
  if (!apiKey) return undefined;
  const config: LlmConfig = {
    apiUrl: env.LLM_API_URL ?? 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: env.LLM_MODEL ?? 'glm-5.3-flash',
    timeoutMs: Number(env.LLM_TIMEOUT_MS ?? 30000),
    batchSize: Number(env.LLM_BATCH_SIZE ?? 20),
    apiKey,
  };
  return (articles: RawArticle[]) => scoreWithLlm(articles, config).then(r => r.kept);
}
