'use client';

import type { SourceCrawlStats } from '@/services/admin';

interface CrawlResultPanelProps {
  results: SourceCrawlStats[];
  /** 本轮总耗时显示（秒） */
  elapsed?: string;
}

/** 逐源抓取结果面板（抓取动作与历史记录共用，样式复用 crawl-* 段） */
export default function CrawlResultPanel({ results, elapsed }: CrawlResultPanelProps) {
  return (
    <section className="crawl-result-panel">
      <div className="crawl-result-head">
        <h2>抓取结果</h2>
        <span className="crawl-result-summary">
          {elapsed !== undefined ? `耗时 ${elapsed}s · ` : ''}
          新入库 <strong className="num-ok">{results.reduce((sum, r) => sum + r.inserted, 0)}</strong>{' '}
          条 · 失败 <strong className="num-bad">{results.filter(r => r.error).length}</strong> 源
        </span>
      </div>
      {results.map(r => (
        <div key={r.source} className="crawl-source-row">
          <span
            className={`crawl-dot ${r.error ? 'dot-bad' : r.note ? 'dot-skip' : 'dot-ok'}`}
            aria-hidden
          />
          <div className="crawl-source-main">
            <span className="crawl-source-name">{r.source}</span>
            {r.error ? (
              <>
                <span className="crawl-source-detail">抓取 {r.fetched} · 入库 {r.inserted}</span>
                <div className="crawl-source-error">error: {r.error}</div>
              </>
            ) : (
              <>
                <span className="crawl-source-detail">
                  抓取 {r.fetched} · 入库 {r.inserted} · 跳过重复 {r.skipped}
                  {(r.failed ?? 0) > 0 ? ` · 条目失败 ${r.failed}` : ''}
                  {(r.junk_filtered ?? 0) > 0 ? ` · 垃圾过滤 ${r.junk_filtered}` : ''}
                  {(r.ai_filtered ?? 0) > 0 ? ` · 无关过滤 ${r.ai_filtered}` : ''}
                  {(r.dup_filtered ?? 0) > 0 ? ` · 同事件去重 ${r.dup_filtered}` : ''}
                  {(r.stale_filtered ?? 0) > 0 ? ` · 旧文过滤 ${r.stale_filtered}` : ''}
                </span>
                {r.note && <div className="crawl-source-note">{r.note}</div>}
              </>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
