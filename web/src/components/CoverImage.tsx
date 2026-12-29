'use client';

import { useState } from 'react';
import { Lightbox, type LightboxImage } from './Lightbox';

/**
 * 图片：外站图片加载失败（防盗链/已失效）时自动隐藏，避免出现碎图占位。
 * 传入 gallery 后可点击打开全屏预览（多图可左右切换）；不传则保持原样（信息流卡片点击走跳转）。
 */
export function CoverImage({
  src,
  alt,
  className,
  gallery,
  index = 0,
}: {
  src: string;
  alt: string;
  className?: string;
  gallery?: LightboxImage[];
  index?: number;
}) {
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  if (failed) return null;
  const zoomable = !!gallery && gallery.length > 0;
  const classes = zoomable ? `${className ?? ''} zoomable`.trim() : className;
  return (
    <>
      <img
        className={classes}
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        onClick={zoomable ? () => setOpen(true) : undefined}
      />
      {open && gallery && (
        <Lightbox images={gallery} initialIndex={index} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
