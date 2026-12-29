'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { logout } from '@/services/auth';
import type { UserInfo } from '@/types/content';

/** 用户下拉菜单：头像 + 用户名，展开角色/管理后台/退出 */
export function UserMenu({ user }: { user: UserInfo }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent): void {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [open]);

  const roleLabel = user.role === 'admin' ? '管理员' : '普通用户';

  return (
    <div className="user-menu" ref={rootRef}>
      <button
        type="button"
        className="user-menu-trigger"
        onClick={() => setOpen(v => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="avatar">{user.username.slice(0, 1).toUpperCase()}</span>
        <span className="user-menu-name">{user.username}</span>
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="user-menu-panel" role="menu">
          <div className="user-menu-head">
            <strong>{user.username}</strong>
            <span>{roleLabel}</span>
          </div>
          {user.role === 'admin' && (
            <Link className="user-menu-item" href="/admin" onClick={() => setOpen(false)}>
              管理后台 <span className="caret">→</span>
            </Link>
          )}
          <button
            type="button"
            className="user-menu-item danger"
            onClick={async () => {
              setOpen(false);
              try {
                await logout();
              } finally {
                // 前台退出回主页；后台退出回登录页并登录后直回后台首页
                window.location.href = pathname.startsWith('/admin')
                  ? '/login?next=/admin'
                  : '/';
              }
            }}
          >
            退出登录
          </button>
        </div>
      )}
    </div>
  );
}
