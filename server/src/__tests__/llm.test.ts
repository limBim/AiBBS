import { describe, it, expect, vi } from 'vitest';
import { scoreWithLlm, buildLlmScorerFromEnv, type LlmConfig } from '../crawler/llm';
import { type RawArticle } from '../crawler/filter';

const CONFIG: LlmConfig = {
  apiUrl: 'https://llm.example/v1/chat/completions',
  apiKey: 'test-key',
  model: 'test-model',
  timeoutMs: 5000,
  batchSize: 2,
};

const ARTICLES: RawArticle[] = [
  { title: 'OpenAI 发布 GPT-6：推理能力大幅提升', body: '多项基准刷新纪录', source_url: 'https://a.com/1' },
  { title: '高盛警告明年消费电子涨价', body: '硬件价格上涨', source_url: 'https://a.com/2' },
  { title: 'Anthropic 更新 Claude 政策', body: '使用政策调整', source_url: 'https://a.com/3' },
];

/** 构造 OpenAI 兼容响应体 */
function okResponse(scores: { id: number; score: number }[], fenced = false) {
  const payload = JSON.stringify({ scores });
  const content = fenced ? '```json\n' + payload + '\n```' : payload;
  return {
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content } }] }),
  };
}

describe('LLM 相关性打分 scoreWithLlm', () => {
  it('全部条目得分 ≥6 时全部保留', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      okResponse([
        { id: 1, score: 9 },
        { id: 2, score: 8 },
        { id: 3, score: 7 },
      ])
    );
    const { kept } = await scoreWithLlm(ARTICLES, CONFIG, fakeFetch);
    expect(kept.map(a => a.source_url)).toEqual(['https://a.com/1', 'https://a.com/2', 'https://a.com/3']);
  });

  it('得分低于 6 的条目被剔除', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      okResponse([
        { id: 1, score: 9 },
        { id: 2, score: 5 },
        { id: 3, score: 0 },
      ])
    );
    const { kept } = await scoreWithLlm(ARTICLES, CONFIG, fakeFetch);
    expect(kept.map(a => a.source_url)).toEqual(['https://a.com/1']);
  });

  it('按 batchSize 分批请求，逐批打分', async () => {
    const fakeFetch = vi
      .fn()
      .mockResolvedValueOnce(okResponse([{ id: 1, score: 9 }, { id: 2, score: 5 }]))
      .mockResolvedValueOnce(okResponse([{ id: 3, score: 8 }]));
    const { kept } = await scoreWithLlm(ARTICLES, CONFIG, fakeFetch);
    expect(fakeFetch).toHaveBeenCalledTimes(2);
    expect(kept.map(a => a.source_url)).toEqual(['https://a.com/1', 'https://a.com/3']);
  });

  it('模型输出带 markdown 围栏时正常解析', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(okResponse([{ id: 1, score: 9 }, { id: 2, score: 5 }, { id: 3, score: 7 }], true));
    const { kept } = await scoreWithLlm(ARTICLES, CONFIG, fakeFetch);
    expect(kept).toHaveLength(2);
  });

  it('请求失败或解析失败时抛错，由调用方回退关键词判定', async () => {
    const failing = vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    await expect(scoreWithLlm(ARTICLES, CONFIG, failing)).rejects.toThrow();
    const badJson = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '我觉得都不错' } }] }),
    });
    await expect(scoreWithLlm(ARTICLES, CONFIG, badJson)).rejects.toThrow();
  });
});

describe('环境变量构建打分器 buildLlmScorerFromEnv', () => {
  it('未配置 LLM_API_KEY 时返回 undefined（走关键词判定）', () => {
    const scorer = buildLlmScorerFromEnv({});
    expect(scorer).toBeUndefined();
  });

  it('配置齐全时返回可用打分器', () => {
    const scorer = buildLlmScorerFromEnv({
      LLM_API_KEY: 'k',
      LLM_API_URL: 'https://llm.example/v1/chat/completions',
      LLM_MODEL: 'm',
    });
    expect(scorer).toBeTypeOf('function');
  });
});
