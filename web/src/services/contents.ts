import { apiGet, apiPost } from './api';
import type { ContentSummary, ContentDetail, CommentNode, Interactions } from '@/types/content';

/** 信息流分页元数据 */
export interface FeedPage {
  items: ContentSummary[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export function listContents(page = 1, limit = 10): Promise<FeedPage> {
  return apiGet(`/api/contents?page=${page}&limit=${limit}`);
}

export function getContent(id: string): Promise<ContentDetail> {
  return apiGet(`/api/contents/${id}`);
}

export function listComments(id: string): Promise<{ items: CommentNode[] }> {
  return apiGet(`/api/contents/${id}/comments`);
}

export function postComment(
  contentId: string,
  body: string,
  parentId?: number
): Promise<{ id: string }> {
  return apiPost(`/api/contents/${contentId}/comments`, {
    body,
    parent_id: parentId ?? null,
  });
}

/** 用户发帖：成功后进入待审核状态 */
export function createPost(title: string, body: string): Promise<{ id: string }> {
  return apiPost('/api/contents', { title, body });
}

/** 互动数据查询：计数与当前用户投票态（未登录时 myInteraction=0） */
export function getInteractions(id: string): Promise<Interactions> {
  return apiGet(`/api/contents/${id}/interactions`);
}

/** 投票：type 1=赞 / -1=踩；重复提交返回 409 */
export function voteContent(id: string, type: 1 | -1): Promise<Interactions> {
  return apiPost(`/api/contents/${id}/vote`, { type });
}
