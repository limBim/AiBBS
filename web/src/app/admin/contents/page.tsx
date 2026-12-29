'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  listAllContents,
  offlineContent,
  restoreContent,
  deleteContent,
  type PendingItem,
} from '@/services/admin';
import { ApiError } from '@/services/api';

const STATUS_LABELS: Record<string, string> = {
  pending: '待审核',
  published: '已发布',
  rejected: '已拒绝',
  offline: '已下架',
};

const STATUS_FILTERS = [
  { value: '', label: '全部' },
  { value: 'published', label: '已发布' },
  { value: 'pending', label: '待审核' },
  { value: 'rejected', label: '已拒绝' },
  { value: 'offline', label: '已下架' },
];

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export default function AdminContentsPage() {
  const [items, setItems] = useState<PendingItem[]>([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (status: string) => {
    setError('');
    try {
      const data = await listAllContents(status || undefined);
      setItems(data.items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('请先登录管理员账号');
      } else if (err instanceof ApiError && err.status === 403) {
        setError('当前账号不是管理员，请用管理员账号重新登录');
      } else {
        setError(err instanceof ApiError ? err.message : '加载文章列表失败');
      }
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [load, filter]);

  async function act(action: () => Promise<unknown>, message: string): Promise<void> {
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(message);
      await load(filter);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败');
    }
  }

  function remove(id: string, title: string): void {
    if (!window.confirm(`确定永久删除「${title}」及其全部评论？此操作不可恢复。`)) return;
    void act(() => deleteContent(id), '已删除');
  }

  return (
    <div className="auth-page admin-page">
      <h1>文章维护</h1>
      <div className="filter-row">
        {STATUS_FILTERS.map(f => (
          <button
            key={f.value}
            className={`btn ${filter === f.value ? '' : 'btn-light'}`}
            onClick={() => setFilter(f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>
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
      {items.length === 0 && !error && <p>没有符合条件的内容</p>}
      <div className="pending-list">
        {items.map(item => (
          <article key={item.id} className="card">
            <h2 className="card-title">{item.title}</h2>
            <div className="card-meta">
              <span
                className={`tag status-${item.status}`}
              >
                {statusLabel(item.status)}
              </span>
              <span>{item.author_name}</span>
              <span>{item.type}</span>
            </div>
            <div className="review-actions">
              {item.status === 'published' && (
                <button
                  className="btn"
                  onClick={() => void act(() => offlineContent(item.id), '已下架')}
                >
                  下架
                </button>
              )}
              {item.status === 'offline' && (
                <button
                  className="btn"
                  onClick={() => void act(() => restoreContent(item.id), '已恢复上架')}
                >
                  恢复上架
                </button>
              )}
              <button
                className="btn btn-reject"
                onClick={() => remove(item.id, item.title)}
              >
                删除
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
