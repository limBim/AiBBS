'use client';

import { useState } from 'react';
import Link from 'next/link';
import { createPost } from '@/services/contents';
import { ApiError } from '@/services/api';

export default function SubmitPage() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await createPost(title, body);
      setSuccess('发布成功，内容已提交审核，通过后将在首页展示');
      setTitle('');
      setBody('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('请先登录后再发帖');
      } else {
        setError(err instanceof ApiError ? err.message : '发帖失败');
      }
    }
  }

  return (
    <div className="auth-page">
      <h1>发帖</h1>
      <form className="auth-form" onSubmit={submit}>
        <input
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="标题"
        />
        <textarea
          value={body}
          onChange={e => setBody(e.target.value)}
          placeholder="正文（与 AI 相关的话题）"
          rows={8}
        />
        {error && (
          <p className="form-error">
            {error}
            {error === '请先登录后再发帖' && <Link href="/login">去登录</Link>}
          </p>
        )}
        {success && <p className="form-success">{success}</p>}
        <button className="btn" type="submit">
          提交审核
        </button>
      </form>
    </div>
  );
}
