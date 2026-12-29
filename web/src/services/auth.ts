import { apiGet, apiPost } from './api';
import type { UserInfo } from '@/types/content';

export function login(username: string, password: string): Promise<UserInfo> {
  return apiPost('/api/auth/login', { username, password });
}

export function register(username: string, password: string): Promise<null> {
  return apiPost('/api/auth/register', { username, password });
}

/** 退出登录：清除 httpOnly cookie */
export function logout(): Promise<null> {
  return apiGet('/api/auth/logout');
}

/** 当前登录用户（未登录返回 null） */
export function getCurrentUser(): Promise<UserInfo | null> {
  return apiGet('/api/auth/me');
}
