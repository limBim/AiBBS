import Link from 'next/link';
import { getServerUser } from '@/services/serverUser';
import { UserMenu } from '@/components/UserMenu';
import { AdminSidebar } from '@/components/AdminSidebar';

/** 管理后台独立布局：深色顶栏（品牌 + 账号下拉）+ 左侧菜单 + 主内容区，与前台完全隔离 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getServerUser();

  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <Link className="admin-brand" href="/admin" title="返回后台首页">
          AI头条
          <span className="admin-brand-sub">管理平台</span>
        </Link>
        <div className="admin-topbar-right">
          {user ? (
            <UserMenu user={user} />
          ) : (
            <Link className="admin-topbar-link" href="/login?next=/admin">去登录</Link>
          )}
        </div>
      </header>
      <div className="admin-body">
        <AdminSidebar />
        <main className="admin-main">{children}</main>
      </div>
    </div>
  );
}
