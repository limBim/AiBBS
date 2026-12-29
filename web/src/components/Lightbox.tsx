'use client';

import { useCallback, useEffect, useState } from 'react';

/** 预览图集元素 */
export interface LightboxImage {
  src: string;
  alt: string;
}

/** 全屏图片预览：图片完整显示不裁剪，左右按钮/方向键切换，Esc 或点击遮罩关闭 */
export function Lightbox({
  images,
  initialIndex,
  onClose,
}: {
  images: LightboxImage[];
  initialIndex: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(initialIndex);
  const [failed, setFailed] = useState(false);
  const total = images.length;

  const prev = useCallback(() => setIndex(i => (i - 1 + total) % total), [total]);
  const next = useCallback(() => setIndex(i => (i + 1) % total), [total]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, prev, next]);

  // 切换图片时重置加载失败状态
  useEffect(() => {
    setFailed(false);
  }, [index]);

  const current = images[index];

  return (
    <div className="lightbox" role="dialog" aria-modal="true" onClick={onClose}>
      <button className="lightbox-close" aria-label="关闭预览" onClick={onClose}>
        ×
      </button>
      {total > 1 && (
        <>
          <button
            className="lightbox-nav lightbox-prev"
            aria-label="上一张"
            onClick={e => {
              e.stopPropagation();
              prev();
            }}
          >
            ‹
          </button>
          <button
            className="lightbox-nav lightbox-next"
            aria-label="下一张"
            onClick={e => {
              e.stopPropagation();
              next();
            }}
          >
            ›
          </button>
        </>
      )}
      {failed ? (
        <p className="lightbox-failed">图片加载失败，可能已被源站移除</p>
      ) : (
        <img
          className="lightbox-img"
          src={current.src}
          alt={current.alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          onClick={e => e.stopPropagation()}
        />
      )}
      {total > 1 && <div className="lightbox-counter">{index + 1} / {total}</div>}
    </div>
  );
}
