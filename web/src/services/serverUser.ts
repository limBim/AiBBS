import { cookies } from 'next/headers';
import { getCurrentUser } from '@/services/auth';
import type { UserInfo } from '@/types/content';

/** 服务端获取当前登录用户：SSR 直连 API 并转发请求 cookie */
export async function getServerUser(): Promise<UserInfo | null> {
  try {
    const cookieStore = await cookies();
    const res = await fetch('http://127.0.0.1:3001/api/auth/me', {
      headers: { cookie: cookieStore.toString() },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { code: number; data: UserInfo | null };
    return body.code === 0 ? body.data : null;
  } catch {
    return null;
  }
}
