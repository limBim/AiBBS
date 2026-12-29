'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  listUsers,
  createUser,
  updateUserRole,
  resetUserPassword,
  deleteUser,
  type AdminUserItem,
} from '@/services/admin';
import { getCurrentUser } from '@/services/auth';
import { ApiError } from '@/services/api';

export default function AdminUsersPage() {
  const [items, setItems] = useState<AdminUserItem[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [role, setRole] = useState('user');
  const [formError, setFormError] = useState('');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);

  // 下拉操作菜单：点击菜单外任意位置关闭
  useEffect(() => {
    if (!menuOpenId) return;
    function onDocClick(e: MouseEvent): void {
      if (!(e.target as HTMLElement).closest('.row-menu')) {
        setMenuOpenId(null);
      }
    }
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [menuOpenId]);

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await listUsers();
      setItems(data.items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('请先登录管理员账号');
      } else if (err instanceof ApiError && err.status === 403) {
        setError('当前账号不是管理员，请用管理员账号重新登录');
      } else {
        setError(err instanceof ApiError ? err.message : '加载用户列表失败');
      }
    }
  }, []);

  useEffect(() => {
    void load();
    void getCurrentUser()
      .then(user => setCurrentUserId(user?.id ?? null))
      .catch(() => setCurrentUserId(null));
  }, [load]);

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError('');
    setNotice('');
    setFormError('');
    if (password !== confirmPassword) {
      setFormError('两次输入的密码不一致');
      return;
    }
    if (password.length < 6) {
      setFormError('密码至少 6 位');
      return;
    }
    try {
      await createUser(username, password, role);
      setNotice(`已创建账号「${username}」`);
      setUsername('');
      setPassword('');
      setConfirmPassword('');
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '创建账号失败');
    }
  }

  async function toggleRole(user: AdminUserItem): Promise<void> {
    const nextRole = user.role === 'admin' ? 'user' : 'admin';
    setError('');
    setNotice('');
    try {
      await updateUserRole(user.id, nextRole);
      setNotice(
        nextRole === 'admin' ? `已将「${user.username}」提升为管理员` : `已将「${user.username}」降为普通用户`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '角色切换失败');
    }
  }

  async function resetPassword(user: AdminUserItem): Promise<void> {
    const newPassword = window.prompt(`输入「${user.username}」的新密码（至少 6 位）：`);
    if (newPassword === null) return;
    if (newPassword.length < 6) {
      setError('密码至少 6 位');
      return;
    }
    setError('');
    setNotice('');
    try {
      await resetUserPassword(user.id, newPassword);
      setNotice(`已重置「${user.username}」的密码`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '重置密码失败');
    }
  }

  function remove(user: AdminUserItem): void {
    const confirmed = window.confirm(
      `确定删除用户「${user.username}」？\n其发布的 ${user.post_count} 条帖子和相关评论将一并删除，此操作不可恢复！`
    );
    if (!confirmed) return;
    setError('');
    setNotice('');
    void deleteUser(user.id)
      .then(() => {
        setNotice('已删除用户');
        return load();
      })
      .catch((err: unknown) => {
        setError(err instanceof ApiError ? err.message : '删除用户失败');
      });
  }

  return (
    <div className="auth-page admin-page">
      <h1>用户管理</h1>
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

      <div className="form-toolbar">
        <button className="btn btn-light" onClick={() => setShowForm(s => !s)}>
          {showForm ? '收起表单' : '+ 新增用户'}
        </button>
      </div>
      {showForm && (
        <form className="auth-form source-form" onSubmit={submit}>
          <input value={username} onChange={e => setUsername(e.target.value)} placeholder="用户名" />
          <div className="pw-field">
            <input
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="密码（至少 6 位）"
              type={showPassword ? 'text' : 'password'}
            />
            <button
              type="button"
              className="pw-toggle"
              onClick={() => setShowPassword(v => !v)}
              aria-label={showPassword ? '隐藏密码' : '显示密码'}
            >
              {showPassword ? '🙈' : '👁'}
            </button>
          </div>
          <div className="pw-field">
            <input
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              placeholder="确认密码"
              type={showConfirm ? 'text' : 'password'}
            />
            <button
              type="button"
              className="pw-toggle"
              onClick={() => setShowConfirm(v => !v)}
              aria-label={showConfirm ? '隐藏密码' : '显示密码'}
            >
              {showConfirm ? '🙈' : '👁'}
            </button>
          </div>
          {formError && <p className="form-error">{formError}</p>}
          <select value={role} onChange={e => setRole(e.target.value)}>
            <option value="user">普通用户</option>
            <option value="admin">管理员</option>
          </select>
          <button className="btn" type="submit">
            创建账号
          </button>
        </form>
      )}

      <table className="source-table user-table">
        <thead>
          <tr>
            <th>用户名</th>
            <th className="col-center">角色</th>
            <th className="col-center">注册时间</th>
            <th className="col-center">发帖数</th>
            <th className="col-actions">操作</th>
          </tr>
        </thead>
        <tbody>
          {items.map(user => {
            const isSelf = currentUserId === user.id;
            return (
              <tr key={user.id} className={isSelf ? 'row-self' : ''}>
                <td>
                  <div className="user-cell">
                    <span className="avatar">{user.username.slice(0, 1).toUpperCase()}</span>
                    <span className="source-name">{user.username}</span>
                    {isSelf && <span className="tag tag-self">当前登录</span>}
                  </div>
                </td>
                <td className="col-center">
                  <span className={`tag ${user.role === 'admin' ? 'tag-news' : 'tag-post'}`}>
                    {user.role === 'admin' ? '管理员' : '普通用户'}
                  </span>
                </td>
                <td className="col-center">
                  {new Date(user.created_at)
                    .toLocaleDateString('zh-CN')
                    .replace(/\//g, '-')}
                </td>
                <td className="col-center">{user.post_count}</td>
                <td className="col-actions">
                  {isSelf ? (
                    <span className="crawl-source-detail">—</span>
                  ) : (
                    <div className="row-menu">
                      <button
                        className="btn btn-light btn-sm"
                        onClick={() => setMenuOpenId(menuOpenId === user.id ? null : user.id)}
                      >
                        操作 <span className="caret">▾</span>
                      </button>
                      {menuOpenId === user.id && (
                        <div className="row-menu-panel">
                          <button
                            className="row-menu-item"
                            onClick={() => {
                              setMenuOpenId(null);
                              void toggleRole(user);
                            }}
                          >
                            {user.role === 'admin' ? '设为普通用户' : '设为管理员'}
                          </button>
                          <button
                            className="row-menu-item"
                            onClick={() => {
                              setMenuOpenId(null);
                              void resetPassword(user);
                            }}
                          >
                            重置密码
                          </button>
                          <button
                            className="row-menu-item danger"
                            onClick={() => {
                              setMenuOpenId(null);
                              remove(user);
                            }}
                          >
                            删除
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
          {items.length === 0 && !error && (
            <tr>
              <td colSpan={5} className="empty">
                暂无用户
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
