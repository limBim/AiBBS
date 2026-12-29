import Link from 'next/link';

const ADMIN_ENTRIES = [
  { href: '/admin/review', title: '审核队列', desc: '处理待审核的用户帖（通过 / 拒绝）' },
  { href: '/admin/contents', title: '文章维护', desc: '全部文章的下架、恢复与删除' },
  { href: '/admin/new', title: '录入新闻 / 评测', desc: '管理员直接发布，无需审核' },
  { href: '/admin/sources', title: '抓取源管理', desc: 'RSS / HTML 源的增删改与启停' },
];

/** 管理后台首页：功能入口 */
export default function AdminHomePage() {
  return (
    <div className="admin-home">
      <h1 className="admin-title">AI头条 - 管理平台</h1>
      <p className="admin-subtitle">选择一个功能进入：</p>
      <ul className="admin-entries">
        {ADMIN_ENTRIES.map(entry => (
          <li key={entry.href}>
            <Link href={entry.href} className="admin-entry">
              <strong>{entry.title}</strong>
              <span>{entry.desc}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
