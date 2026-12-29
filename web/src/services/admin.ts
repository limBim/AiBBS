import { apiGet, apiPost, apiPatch, apiPut, apiDelete } from './api';

export interface PendingItem {
  id: string;
  type: string;
  title: string;
  body: string;
  status: string;
  created_at: string;
  author_name: string;
}

/** 管理员待审核列表 */
export function listPendingContents(): Promise<{ items: PendingItem[] }> {
  return apiGet('/api/admin/contents?status=pending');
}

/** 审核通过 */
export function approveContent(id: string): Promise<{ id: string }> {
  return apiPost(`/api/admin/contents/${id}/approve`, {});
}

/** 审核拒绝 */
export function rejectContent(id: string, reason: string): Promise<{ id: string }> {
  return apiPost(`/api/admin/contents/${id}/reject`, { reason });
}

/** 管理员录入新闻/评测：直接发布 */
export function createContent(
  type: string,
  title: string,
  body: string,
  sourceUrl?: string
): Promise<{ id: string }> {
  return apiPost('/api/admin/contents', {
    type,
    title,
    body,
    source_url: sourceUrl?.trim() ? sourceUrl.trim() : null,
  });
}

/** 文章维护：全部文章列表，可按状态过滤 */
export function listAllContents(status?: string): Promise<{ items: PendingItem[] }> {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiGet(`/api/admin/contents${query}`);
}

/** 下架文章 */
export function offlineContent(id: string): Promise<{ id: string }> {
  return apiPost(`/api/admin/contents/${id}/offline`, {});
}

/** 恢复上架 */
export function restoreContent(id: string): Promise<{ id: string }> {
  return apiPost(`/api/admin/contents/${id}/restore`, {});
}

/** 永久删除文章（含评论） */
export function deleteContent(id: string): Promise<{ id: string }> {
  return apiDelete(`/api/admin/contents/${id}`);
}

/** 抓取源 */
export interface CrawlSource {
  id: string;
  name: string;
  type: string;
  url: string;
  limit_count: number;
  enabled: boolean;
  created_at: string;
}

export function listSources(): Promise<{ items: CrawlSource[] }> {
  return apiGet('/api/admin/crawl-sources');
}

export function createSource(
  name: string,
  type: string,
  url: string,
  limitCount?: number
): Promise<{ id: string }> {
  return apiPost('/api/admin/crawl-sources', {
    name,
    type,
    url,
    limit_count: limitCount,
  });
}

export function updateSource(
  id: string,
  patch: { enabled?: boolean; limit_count?: number }
): Promise<{ id: string }> {
  return apiPatch(`/api/admin/crawl-sources/${id}`, patch);
}

export function deleteSource(id: string): Promise<{ id: string }> {
  return apiDelete(`/api/admin/crawl-sources/${id}`);
}

/** 抓取源逐源统计 */
export interface SourceCrawlStats {
  source: string;
  fetched: number;
  inserted: number;
  skipped: number;
  failed?: number;
  /** 以下各项为筛选策略统计；历史记录（迁移 009 之前的旧 JSONB）可能缺失，用可选字段 */
  junk_filtered?: number;
  ai_filtered?: number;
  dup_filtered?: number;
  stale_filtered?: number;
  error?: string;
  note?: string;
}

/** 手动触发一次抓取（全部启用源） */
export function runCrawler(): Promise<{ results: SourceCrawlStats[] }> {
  return apiPost('/api/admin/crawler/run', {});
}

/** 定时抓取设置：间隔分钟数存 app_settings（迁移 011） */
export function getCrawlSettings(): Promise<{ interval_minutes: number }> {
  return apiGet('/api/admin/crawler/settings');
}

export function saveCrawlSettings(intervalMinutes: number): Promise<{ interval_minutes: number }> {
  return apiPut('/api/admin/crawler/settings', { interval_minutes: intervalMinutes });
}

/** 抓取历史一轮记录（逐源明细存 results） */
export interface CrawlHistoryItem {
  id: string;
  started_at: string;
  elapsed_seconds: number;
  results: SourceCrawlStats[];
}

/** 抓取历史：最近若干轮，按时间倒序 */
export function listCrawlHistory(): Promise<{ items: CrawlHistoryItem[] }> {
  return apiGet('/api/admin/crawler/history');
}

/** 用户列表项 */
export interface AdminUserItem {
  id: string;
  username: string;
  role: string;
  created_at: string;
  post_count: number;
}

/** 用户列表（含发帖数） */
export function listUsers(): Promise<{ items: AdminUserItem[] }> {
  return apiGet('/api/admin/users');
}

/** 管理员创建账号（指定角色） */
export function createUser(username: string, password: string, role: string): Promise<null> {
  return apiPost('/api/admin/users', { username, password, role });
}

/** 切换用户角色 */
export function updateUserRole(id: string, role: string): Promise<{ id: string }> {
  return apiPatch(`/api/admin/users/${id}/role`, { role });
}

/** 重置用户密码 */
export function resetUserPassword(id: string, password: string): Promise<{ id: string }> {
  return apiPost(`/api/admin/users/${id}/reset-password`, { password });
}

/** 删除用户（其帖子和评论级联删除） */
export function deleteUser(id: string): Promise<{ id: string }> {
  return apiDelete(`/api/admin/users/${id}`);
}
