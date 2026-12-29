'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { register, login } from '@/services/auth';
import { ApiError } from '@/services/api';

export default function RegisterPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError('');
    try {
      await register(username, password);
      // 注册成功后直接登录，无需二次输入
      await login(username, password);
      router.push('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '注册失败');
    }
  }

  return (
    <div className="auth-page">
      <h1>注册</h1>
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
          placeholder="密码（至少 6 位）"
          autoComplete="new-password"
        />
        {error && <p className="form-error">{error}</p>}
        <button className="btn" type="submit">
          注册并登录
        </button>
      </form>
      <p className="auth-switch">
        已有账号？
        <Link href="/login">登录</Link>
      </p>
    </div>
  );
}
