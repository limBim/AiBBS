'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const ADMIN_NAV = [
  { href: '/admin/review', label: '审核队列', icon: '☑' },
  { href: '/admin/contents', label: '文章维护', icon: '▤' },
  { href: '/admin/new', label: '录入新闻 / 评测', icon: '✎' },
  { href: '/admin/sources', label: '抓取源管理', icon: '↻' },
  { href: '/admin/users', label: '用户管理', icon: '☰' },
];

/** 后台左侧菜单：当前项蓝条高亮（返回后台首页点顶栏 logo） */
export function AdminSidebar() {
  const pathname = usePathname();

  return (
    <aside className="admin-side">
      <div className="admin-side-title">内容管理</div>
      {ADMIN_NAV.map(item => (
        <Link
          key={item.href}
          href={item.href}
          className={`admin-side-link${pathname.startsWith(item.href) ? ' active' : ''}`}
        >
          <span className="ico">{item.icon}</span>
          {item.label}
        </Link>
      ))}
    </aside>
  );
}
