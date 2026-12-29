'use client';

import { useEffect, useState } from 'react';

/** 显示阈值：滚动超过 400px 出现，回到顶部区域（≤400px）隐藏 */
const SHOW_THRESHOLD_PX = 400;

/** 返回顶部浮动按钮：sticky 跟随主体内容容器右缘（外侧 24px），视口底部粘滞；点击平滑滚顶（原生 scrollTo，零依赖）。
 *  sticky 元素必须常驻文档流占位（卸载会引发页面高度跳动），故用透明度切换显隐 */
export function BackToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > SHOW_THRESHOLD_PX);
    // 挂载时先同步一次初始态：分页等路由导航后滚动位置已归零但可能不触发 scroll 事件
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <button
      type="button"
      className={visible ? 'back-to-top visible' : 'back-to-top'}
      aria-label="返回顶部"
      tabIndex={visible ? 0 : -1}
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
    >
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M10 16V4M10 4l-5.5 5.5M10 4l5.5 5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
