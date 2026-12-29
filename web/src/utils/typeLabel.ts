import type { ContentType } from '@/types/content';

const MAP: Record<ContentType, { label: string; className: string }> = {
  news: { label: '新闻', className: 'tag-news' },
  review: { label: '评测', className: 'tag-review' },
  post: { label: '帖子', className: 'tag-post' },
};

export function typeInfo(t: ContentType): { label: string; className: string } {
  return MAP[t] ?? MAP.post;
}
