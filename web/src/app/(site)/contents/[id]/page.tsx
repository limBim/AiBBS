import { notFound } from 'next/navigation';
import { type ReactNode } from 'react';
import { getContent, listComments, getInteractions } from '@/services/contents';
import { CommentSection } from '@/components/CommentSection';
import { CoverImage } from '@/components/CoverImage';
import { VoteButtons } from '@/components/VoteButtons';
import { type LightboxImage } from '@/components/Lightbox';
import { typeInfo } from '@/utils/typeLabel';
import { formatDate } from '@/utils/formatDate';
import type { Interactions } from '@/types/content';

export const dynamic = 'force-dynamic';

/** 构建 Lightbox 图集：封面在前，正文其余图片按出现顺序排在后面（封面重复的跳过） */
function buildGallery(
  coverUrl: string | null,
  bodyImages: { url: string; para: number }[],
  title: string
): LightboxImage[] {
  const images: LightboxImage[] = [];
  if (coverUrl) images.push({ src: coverUrl, alt: title });
  for (const img of bodyImages) {
    if (img.url !== coverUrl && !images.some(g => g.src === img.url)) {
      images.push({ src: img.url, alt: title });
    }
  }
  return images;
}

/** 正文按行分段，图片按 para 序号插入其前方段数对应的位置（para 超出段数则追加尾部）；
 *  每张图携带图集与自身序号，点击可打开全屏预览 */
function renderBodyParagraphs(
  body: string,
  bodyImages: { url: string; para: number }[],
  gallery: LightboxImage[],
  coverUrl: string | null,
  title: string
): ReactNode[] {
  const lines = body.split('\n');
  const urlIndex = new Map(gallery.map((g, i) => [g.src, i]));
  // 封面已在顶部展示，正文原位插图跳过同一张，避免重复
  const inline = bodyImages.filter(img => img.url !== coverUrl);
  const byPara = new Map<number, string[]>();
  const tail: string[] = [];
  for (const img of inline) {
    if (img.para >= 0 && img.para < lines.length) {
      const arr = byPara.get(img.para) ?? [];
      arr.push(img.url);
      byPara.set(img.para, arr);
    } else {
      tail.push(img.url);
    }
  }
  const elements: ReactNode[] = [];
  lines.forEach((line, i) => {
    for (const url of byPara.get(i) ?? []) {
      elements.push(
        <CoverImage
          key={`img-${i}-${url}`}
          src={url}
          alt={title}
          className="body-image"
          gallery={gallery}
          index={urlIndex.get(url) ?? 0}
        />
      );
    }
    elements.push(<p key={`p-${i}`}>{line}</p>);
  });
  for (const url of tail) {
    elements.push(
      <CoverImage
        key={`img-tail-${url}`}
        src={url}
        alt={title}
        className="body-image"
        gallery={gallery}
        index={urlIndex.get(url) ?? 0}
      />
    );
  }
  return elements;
}

export default async function ContentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let content;
  let comments;
  let interactions: Interactions = { likeCount: 0, dislikeCount: 0, myInteraction: 0 };
  try {
    [content, comments] = await Promise.all([getContent(id), listComments(id)]);
  } catch {
    notFound();
  }
  // 互动数据拉取失败不影响详情页展示（回退全 0，按钮点击后再取真实态）
  try {
    interactions = await getInteractions(id);
  } catch {
    // 保持默认全 0
  }
  const tag = typeInfo(content.type);
  const gallery = buildGallery(content.cover_url, content.body_images ?? [], content.title);

  return (
    <article className="detail">
      <span className={`tag ${tag.className}`}>{tag.label}</span>
      <h1>{content.title}</h1>
      <div className="detail-meta">
        <time>发布于 {formatDate(content.publish_at)}</time>
      </div>
      {content.cover_url && (
        <CoverImage
          src={content.cover_url}
          alt={content.title}
          className="detail-cover"
          gallery={gallery}
          index={0}
        />
      )}
      {content.body ? (
        <div className="detail-body">
          {renderBodyParagraphs(content.body, content.body_images ?? [], gallery, content.cover_url, content.title)}
        </div>
      ) : (
        <p className="detail-empty">本文抓取自外部来源，正文请查看下方原文链接。</p>
      )}
      {content.source_url && (
        <p className="detail-source">
          来源：
          <a href={content.source_url} target="_blank" rel="noreferrer noopener">
            【原文】
          </a>
        </p>
      )}
      <VoteButtons contentId={id} initial={interactions} />
      <CommentSection contentId={id} initialItems={comments.items} />
    </article>
  );
}
