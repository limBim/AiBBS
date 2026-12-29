'use client';

import { useEffect, useState } from 'react';
import { runCrawler, type SourceCrawlStats } from '@/services/admin';
import { ApiError } from '@/services/api';
import CrawlResultPanel from './CrawlResultPanel';

/** 整体抓取失败时的错误详情 */
interface CrawlFailure {
  status: number | null;
  message: string;
  hint: string;
}

/** 「立即抓取」按钮与逐源结果/错误面板（抓取源管理页使用，样式复用 crawl-* 段）；
 *  actionSlot：渲染在按钮右侧同一行的操作插槽（定时抓取间隔设置控件） */
export default function CrawlRunner({
  onCrawled,
  actionSlot,
}: {
  onCrawled?: () => void;
  actionSlot?: React.ReactNode;
}) {
  const [crawling, setCrawling] = useState(false);
  const [crawlSeconds, setCrawlSeconds] = useState(0);
  const [crawlResults, setCrawlResults] = useState<SourceCrawlStats[] | null>(null);
  const [crawlElapsed, setCrawlElapsed] = useState('');
  const [crawlFailure, setCrawlFailure] = useState<CrawlFailure | null>(null);

  // 抓取是多源并行（约 10~30 秒），按钮上实时显示已等待秒数，避免误以为卡死
  useEffect(() => {
    if (!crawling) return;
    setCrawlSeconds(0);
    const timer = setInterval(() => setCrawlSeconds(s => s + 1), 1000);
    return () => clearInterval(timer);
  }, [crawling]);

  async function crawlNow(): Promise<void> {
    setCrawlResults(null);
    setCrawlFailure(null);
    setCrawling(true);
    const startedAt = Date.now();
    try {
      const { results } = await runCrawler();
      setCrawlElapsed(((Date.now() - startedAt) / 1000).toFixed(1));
      setCrawlResults(results);
      onCrawled?.();
    } catch (err) {
      if (err instanceof ApiError) {
        const hint =
          err.status === 401
            ? '请先用管理员账号登录后重试'
            : err.status === 403
              ? '当前账号不是管理员，请用管理员账号重新登录'
              : err.status === 500 && err.message.includes('非预期的响应')
                ? '代理转发长请求超时或服务异常，请重试一次；若反复出现请检查 API 服务进程'
                : '后端 API 服务可能未启动或异常，请检查服务进程后重试';
        setCrawlFailure({ status: err.status, message: err.message, hint });
      } else {
        // fetch 本身抛错（网络不可达等），此时没有任何 HTTP 响应
        setCrawlFailure({
          status: null,
          message: err instanceof Error ? err.message : String(err),
          hint: '网络请求未到达服务（后端 API 或代理可能未启动），请检查服务进程后重试',
        });
      }
    } finally {
      setCrawling(false);
    }
  }

  return (
    <>
      <div className="crawl-row">
        <button className="btn btn-light" onClick={() => void crawlNow()} disabled={crawling}>
          {crawling ? `抓取中… ${crawlSeconds}s` : '立即抓取 AI 新闻'}
        </button>
        {actionSlot}
      </div>
      {crawlFailure && (
        <section className="crawl-error-panel">
          <h3>抓取请求失败</h3>
          {crawlFailure.status !== null && (
            <div className="crawl-error-row">
              <span className="k">HTTP 状态</span>
              <span className="v">{crawlFailure.status}</span>
            </div>
          )}
          <div className="crawl-error-row">
            <span className="k">原始信息</span>
            <span className="v">{crawlFailure.message}</span>
          </div>
          <div className="crawl-error-row">
            <span className="k">发生位置</span>
            <span className="v">POST /api/admin/crawler/run</span>
          </div>
          <p className="crawl-error-tip">排查建议：{crawlFailure.hint}</p>
        </section>
      )}
      {crawlResults && <CrawlResultPanel results={crawlResults} elapsed={crawlElapsed} />}
    </>
  );
}
