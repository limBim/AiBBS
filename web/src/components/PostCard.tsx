import Link from 'next/link';
import { formatDate } from '@/utils/formatDate';
import { typeInfo } from '@/utils/typeLabel';
import { CoverImage } from '@/components/CoverImage';
import type { ContentSummary } from '@/types/content';

/** 信息流卡片（左文右图）：type 标签 + 标题 + 摘要 + 相对时间，右侧 16:9 封面缩略图（无封面时纯文字） */
export function PostCard({ content }: { content: ContentSummary }) {
  const tag = typeInfo(content.type);
  const summary =
    content.body.length > 120 ? `${content.body.slice(0, 120)}…` : content.body;

  return (
    <article className="card">
      <div className="card-main">
        <Link className="card-title" href={`/contents/${content.id}`}>
          {content.title}
        </Link>
        <p className="card-summary">{summary}</p>
        <div className="card-meta">
          <span className={`tag ${tag.className}`}>{tag.label}</span>
          <time>{formatDate(content.publish_at)}</time>
        </div>
        {(content.like_count !== undefined || content.comment_count !== undefined) && (
          <div className="card-stats">
            <span>赞 {content.like_count ?? 0}</span>
            <span className="card-stats-dot">·</span>
            <span>评论 {content.comment_count ?? 0}</span>
          </div>
        )}
      </div>
      {content.cover_url && (
        <CoverImage src={content.cover_url} alt={content.title} className="card-cover" />
      )}
    </article>
  );
}
