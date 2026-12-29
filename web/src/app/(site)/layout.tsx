import Link from 'next/link';
import '../globals.css';
import { getServerUser } from '@/services/serverUser';
import { UserMenu } from '@/components/UserMenu';
import { BackToTop } from '@/components/BackToTop';

/** 前台布局：Header/Footer 只作用于 (site) 分组内的页面 */
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const user = await getServerUser();

  return (
    <>
      {/* 思源黑体 webfont：CDN 分片按需加载（unicode-range），失败回退系统栈；仅前台阅读场景使用（宪法第 46 条） */}
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-sc@5.2.5/400.css" />
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-sc@5.2.5/700.css" />
      <header className="site-header">
        <div className="wrap header-inner">
          <Link className="logo" href="/">AI头条</Link>
          <nav className="header-nav">
            <Link href="/submit">发帖</Link>
            {user ? (
              <UserMenu user={user} />
            ) : (
              <>
                <Link href="/login">登录</Link>
                <Link href="/register">注册</Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="wrap main-content">
        {children}
        <BackToTop />
      </main>
      <footer className="site-footer wrap">AI头条 · MVP</footer>
    </>
  );
}
