'use client';

import Link from 'next/link';

interface PaginationProps {
  page: number;
  totalPages: number;
  pageSize: number;
  /** 总条数（来自列表接口返回的 total，用于范围提示，不做前端估算） */
  total: number;
}

const PAGE_SIZE_OPTIONS = [10, 20, 50];

/** 信息流分页条：左侧范围总数提示 + 页码链接（首尾页恒显、当前页前后各 1 页、单页空洞直接补齐）+ 每页条数切换 */
export function Pagination({ page, totalPages, pageSize, total }: PaginationProps) {
  if (totalPages <= 1 && pageSize === 10) return null;

  const href = (p: number, s: number) => `/?page=${p}&limit=${s}`;
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  // 首末页恒显、当前页前后各 1 页；相邻显示页之间只隔 1 页时补齐该页（如第 1 页显示 1 2 3 … 17 而非 1 2 … 17）
  const pages: number[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || Math.abs(p - page) <= 1) {
      pages.push(p);
    }
  }
  for (let i = pages.length - 1; i > 0; i--) {
    if (pages[i] - pages[i - 1] === 2) {
      pages.splice(i, 0, pages[i] - 1);
    }
  }

  return (
    <nav className="pagination" aria-label="信息流分页">
      <div className="pagination-info">
        第 {from}-{to} 条，共 {total} 条
      </div>
      <div className="pagination-pages">
        {page > 1 && (
          <Link href={href(page - 1, pageSize)}>上一页</Link>
        )}
        {pages.map((p, i) => (
          <span key={p} className="pagination-item">
            {i > 0 && p - pages[i - 1] > 1 && <span className="ellipsis">…</span>}
            {p === page ? (
              <strong className="current">{p}</strong>
            ) : (
              <Link href={href(p, pageSize)}>{p}</Link>
            )}
          </span>
        ))}
        {page < totalPages && (
          <Link href={href(page + 1, pageSize)}>下一页</Link>
        )}
      </div>
      <div className="pagination-size">
        每页
        <select
          value={pageSize}
          onChange={e => {
            window.location.href = href(1, Number(e.target.value));
          }}
        >
          {PAGE_SIZE_OPTIONS.map(s => (
            <option key={s} value={s}>
              {s} 条
            </option>
          ))}
        </select>
      </div>
    </nav>
  );
}
