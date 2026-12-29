'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  listPendingContents,
  approveContent,
  rejectContent,
  type PendingItem,
} from '@/services/admin';
import { ApiError } from '@/services/api';

export default function AdminReviewPage() {
  const [items, setItems] = useState<PendingItem[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await listPendingContents();
      setItems(data.items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('请先登录管理员账号');
      } else if (err instanceof ApiError && err.status === 403) {
        setError('当前账号不是管理员（可能已被其他账号登录覆盖），请用管理员账号重新登录');
      } else {
        setError(err instanceof ApiError ? err.message : '加载待审核列表失败');
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function approve(id: string): Promise<void> {
    setNotice('');
    try {
      await approveContent(id);
      setNotice('已通过');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '通过操作失败');
    }
  }

  async function reject(id: string, title: string): Promise<void> {
    const reason = window.prompt(`输入拒绝「${title}」的理由：`);
    if (reason === null) return;
    if (reason.trim() === '') {
      setError('拒绝理由不能为空');
      return;
    }
    setNotice('');
    try {
      await rejectContent(id, reason.trim());
      setNotice('已拒绝');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '拒绝操作失败');
    }
  }

  return (
    <div className="auth-page admin-page">
      <h1>审核后台</h1>
      {error && (
        <p className="form-error">
          {error}
          {(error === '请先登录管理员账号' ||
            error ===
              '当前账号不是管理员（可能已被其他账号登录覆盖），请用管理员账号重新登录') && (
            <Link href="/login?next=/admin">去登录</Link>
          )}
        </p>
      )}
      {notice && <p className="form-success">{notice}</p>}
      {items.length === 0 && !error && <p>当前没有待审核内容</p>}
      <div className="pending-list">
        {items.map(item => (
          <article key={item.id} className="card">
            <h2 className="card-title">{item.title}</h2>
            <p className="card-summary">{item.body}</p>
            <div className="card-meta">
              <span>{item.author_name}</span>
              <span>{item.type}</span>
            </div>
            <div className="review-actions">
              <button className="btn" onClick={() => void approve(item.id)}>
                通过
              </button>
              <button
                className="btn btn-reject"
                onClick={() => void reject(item.id, item.title)}
              >
                拒绝
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
