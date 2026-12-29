import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI头条',
  description: 'AI 新闻、评测与社区讨论',
};

/** 根布局：全局壳（前台 Header/Footer 在 (site) 分组，后台在 admin 独立布局） */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
