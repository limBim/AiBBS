'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { login } from '@/services/auth';
import { ApiError } from '@/services/api';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError('');
    try {
      await login(username, password);
      // 优先返回来源页（如审核页），仅允许站内路径，其余回首页
      const next = new URLSearchParams(window.location.search).get('next') ?? '/';
      const target = next.startsWith('/') && !next.startsWith('//') ? next : '/';
      router.push(target);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '登录失败');
    }
  }

  return (
    <div className="auth-page">
      <h1>登录</h1>
      <form className="auth-form" onSubmit={submit}>
        <input
          value={username}
          onChange={e => setUsername(e.target.value)}
          placeholder="用户名"
          autoComplete="username"
        />
        <input
          type="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          placeholder="密码"
          autoComplete="current-password"
        />
        {error && <p className="form-error">{error}</p>}
        <button className="btn" type="submit">
          登录
        </button>
      </form>
      <p className="auth-switch">
        还没有账号？
        <Link href="/register">注册</Link>
      </p>
    </div>
  );
}
