'use client';

import { useState } from 'react';
import Link from 'next/link';
import { createContent } from '@/services/admin';
import { ApiError } from '@/services/api';

export default function AdminNewPage() {
  const [type, setType] = useState('news');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await createContent(type, title, body, sourceUrl);
      setSuccess('已发布，内容已进入首页信息流');
      setTitle('');
      setBody('');
      setSourceUrl('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('请先登录管理员账号');
      } else if (err instanceof ApiError && err.status === 403) {
        setError('当前账号不是管理员，请用管理员账号重新登录');
      } else {
        setError(err instanceof ApiError ? err.message : '录入失败');
      }
    }
  }

  return (
    <div className="auth-page admin-page">
      <h1>录入新闻 / 评测</h1>
      <p className="entry-tip">录入后直接发布，无需审核。此入口用于手动录入占位数据。</p>
      <form className="auth-form" onSubmit={submit}>
        <select value={type} onChange={e => setType(e.target.value)}>
          <option value="news">新闻</option>
          <option value="review">评测</option>
        </select>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="标题" />
        <textarea
          value={body}
          onChange={e => setBody(e.target.value)}
          placeholder="正文"
          rows={8}
        />
        <input
          value={sourceUrl}
          onChange={e => setSourceUrl(e.target.value)}
          placeholder="来源链接（可选）"
        />
        {error && (
          <p className="form-error">
            {error}
            {(error === '请先登录管理员账号' || error === '当前账号不是管理员，请用管理员账号重新登录') && (
              <Link href="/login?next=/admin">去登录</Link>
            )}
          </p>
        )}
        {success && <p className="form-success">{success}</p>}
        <button className="btn" type="submit">
          发布
        </button>
      </form>
    </div>
  );
}
