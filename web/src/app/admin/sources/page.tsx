'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  listSources,
  createSource,
  updateSource,
  deleteSource,
  listCrawlHistory,
  getCrawlSettings,
  saveCrawlSettings,
  type CrawlSource,
  type CrawlHistoryItem,
} from '@/services/admin';
import { ApiError } from '@/services/api';
import CrawlRunner from '@/components/CrawlRunner';
import CrawlResultPanel from '@/components/CrawlResultPanel';

type TabKey = 'sources' | 'history';

/** 可选定时抓取间隔（分钟）：AI 打分上线后每轮消耗 token，避免过频 */
const INTERVAL_OPTIONS = [15, 30, 60, 120, 240];

export default function AdminSourcesPage() {
  const [items, setItems] = useState<CrawlSource[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState('rss');
  const [url, setUrl] = useState('');
  const [limitCount, setLimitCount] = useState('10');
  const [showForm, setShowForm] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('sources');
  const [history, setHistory] = useState<CrawlHistoryItem[] | null>(null);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [intervalMin, setIntervalMin] = useState<number>(30);
  const [savingInterval, setSavingInterval] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await listSources();
      setItems(data.items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('请先登录管理员账号');
      } else if (err instanceof ApiError && err.status === 403) {
        setError('当前账号不是管理员，请用管理员账号重新登录');
      } else {
        setError(err instanceof ApiError ? err.message : '加载抓取源失败');
      }
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const data = await listCrawlHistory();
      setHistory(data.items);
    } catch {
      // 历史加载失败不打断主流程，页面保留其余功能
      setHistory(null);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadHistory();
    void getCrawlSettings()
      .then(d => setIntervalMin(d.interval_minutes))
      .catch(() => {
        // 设置读取失败保持默认 30 分钟展示，保存时会再校验
      });
  }, [load, loadHistory]);

  const refreshHistory = useCallback(() => {
    void loadHistory();
  }, [loadHistory]);

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await createSource(name, type, url, Number(limitCount) || undefined);
      setNotice('已新增抓取源');
      setName('');
      setUrl('');
      setLimitCount('10');
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '新增抓取源失败');
    }
  }

  async function toggleEnabled(source: CrawlSource): Promise<void> {
    setError('');
    setNotice('');
    try {
      await updateSource(source.id, { enabled: !source.enabled });
      setNotice(source.enabled ? '已停用' : '已启用');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败');
    }
  }

  function remove(source: CrawlSource): void {
    if (!window.confirm(`确定删除抓取源「${source.name}」？`)) return;
    setError('');
    setNotice('');
    void deleteSource(source.id)
      .then(() => {
        setNotice('已删除');
        return load();
      })
      .catch((err: unknown) => {
        setError(err instanceof ApiError ? err.message : '删除失败');
      });
  }

  async function saveInterval(): Promise<void> {
    setSavingInterval(true);
    setError('');
    setNotice('');
    try {
      const d = await saveCrawlSettings(intervalMin);
      setIntervalMin(d.interval_minutes);
      setNotice(`定时抓取间隔已设为 ${d.interval_minutes} 分钟，保存即生效`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '保存定时设置失败');
    } finally {
      setSavingInterval(false);
    }
  }

  return (
    <div className="auth-page admin-page">
      <h1>抓取源管理</h1>
      <CrawlRunner
        onCrawled={refreshHistory}
        actionSlot={
          <>
            <span className="settings-label">定时抓取间隔</span>
            <select value={intervalMin} onChange={e => setIntervalMin(Number(e.target.value))}>
              {INTERVAL_OPTIONS.map(m => (
                <option key={m} value={m}>
                  {m} 分钟
                </option>
              ))}
            </select>
            <button className="btn btn-light btn-sm" disabled={savingInterval} onClick={() => void saveInterval()}>
              {savingInterval ? '保存中…' : '保存'}
            </button>
          </>
        }
      />
      <p className="entry-tip crawl-topbar-tip">
        每 {intervalMin} 分钟自动抓取一次，保存即生效、无需重启；手动抓取不受影响
      </p>
      {error && (
        <p className="form-error">
          {error}
          {(error === '请先登录管理员账号' ||
            error === '当前账号不是管理员，请用管理员账号重新登录') && (
            <Link href="/login?next=/admin">去登录</Link>
          )}
        </p>
      )}
      {notice && <p className="form-success">{notice}</p>}

      <div className="admin-tabs">
        <button
          className={`admin-tab ${activeTab === 'sources' ? 'active' : ''}`}
          onClick={() => setActiveTab('sources')}
        >
          抓取源列表（{items.length}）
        </button>
        <button
          className={`admin-tab ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          抓取历史
        </button>
      </div>

      {activeTab === 'sources' && (
        <>
          <div className="form-toolbar">
            <button className="btn btn-light" onClick={() => setShowForm(s => !s)}>
              {showForm ? '收起表单' : '+ 新增源'}
            </button>
          </div>
          {showForm && (
            <form className="auth-form source-form" onSubmit={submit}>
              <input value={name} onChange={e => setName(e.target.value)} placeholder="源名称" />
              <select value={type} onChange={e => setType(e.target.value)}>
                <option value="rss">RSS</option>
                <option value="hn_algolia">HN Algolia JSON</option>
                <option value="html">HTML 页面解析</option>
              </select>
              <input value={url} onChange={e => setUrl(e.target.value)} placeholder="源地址" />
              <input
                value={limitCount}
                onChange={e => setLimitCount(e.target.value)}
                placeholder="每次抓取条数（默认 10）"
                inputMode="numeric"
              />
              <button className="btn" type="submit">
                新增源
              </button>
            </form>
          )}
          <table className="source-table">
            <thead>
              <tr>
                <th>名称</th>
                <th>类型</th>
                <th>状态</th>
                <th>每次条数</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map(source => (
                <tr key={source.id}>
                  <td>
                    <span className="source-name">{source.name}</span>
                    <span className="source-url">{source.url}</span>
                  </td>
                  <td>{source.type}</td>
                  <td>
                    <span className={`tag ${source.enabled ? 'tag-news' : ''}`}>
                      {source.enabled ? '启用中' : '已停用'}
                    </span>
                  </td>
                  <td>{source.limit_count}</td>
                  <td>
                    <button className="btn btn-light btn-sm" onClick={() => void toggleEnabled(source)}>
                      {source.enabled ? '停用' : '启用'}
                    </button>
                    <button className="btn btn-reject btn-sm" onClick={() => remove(source)}>
                      删除
                    </button>
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty">
                    暂无抓取源，点击右上角「+ 新增源」添加
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </>
      )}

      {activeTab === 'history' && (
        <>
          {history !== null && history.length === 0 && <p className="entry-tip">暂无抓取记录</p>}
          {history !== null && history.length > 0 && (
            <div className="pending-list">
              {history.map(h => (
                <article key={h.id} className="card history-card">
                  <div className="history-head">
                    <span className="history-time">
                      {new Date(h.started_at).toLocaleString('zh-CN', { hour12: false })}
                    </span>
                    <span className="crawl-result-summary">
                      耗时 {h.elapsed_seconds}s · 新入库{' '}
                      <strong className="num-ok">{h.results.reduce((sum, r) => sum + r.inserted, 0)}</strong>{' '}
                      条 · 失败{' '}
                      <strong className="num-bad">{h.results.filter(r => r.error).length}</strong> 源
                    </span>
                    <button
                      className="btn btn-light"
                      onClick={() => setExpandedRunId(expandedRunId === h.id ? null : h.id)}
                    >
                      {expandedRunId === h.id ? '收起明细' : '展开明细'}
                    </button>
                  </div>
                  {expandedRunId === h.id && <CrawlResultPanel results={h.results} />}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
