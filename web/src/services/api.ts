/** 统一请求封装：SSR 直连 API 服务，浏览器端走同源 /api 代理（宪法第 15 条响应格式） */

const API_BASE =
  typeof window === 'undefined'
    ? process.env.API_INTERNAL_BASE ?? 'http://127.0.0.1:3001'
    : '';

interface ApiBody<T> {
  code: number;
  data: T | null;
  message: string;
}

export class ApiError extends Error {
  /** 业务码：0 成功，1 业务失败 */
  readonly code: number;
  /** HTTP 状态码（401 未登录、404 不存在等） */
  readonly status: number;

  constructor(message: string, code: number, status: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function parse<T>(res: Response): Promise<T> {
  const raw = await res.text();
  let body: ApiBody<T>;
  try {
    body = JSON.parse(raw) as ApiBody<T>;
  } catch {
    // 代理/网关返回非 JSON 错误页（如 502/504 HTML）时，保留 HTTP 状态码而不是抛无意义的语法错误
    throw new ApiError(`服务返回了非预期的响应（HTTP ${res.status}）`, 1, res.status);
  }
  if (body.code !== 0) {
    throw new ApiError(body.message, body.code, res.status);
  }
  return body.data as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { cache: 'no-store' });
  return parse<T>(res);
}

export async function apiPost<T>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parse<T>(res);
}

export async function apiPatch<T>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parse<T>(res);
}

export async function apiPut<T>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parse<T>(res);
}

export async function apiDelete<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  return parse<T>(res);
}
