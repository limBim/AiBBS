/** API 统一响应格式（宪法第 15 条）：{ code, data, message } */
export interface ApiBody<T> {
  code: number;
  data: T | null;
  message: string;
}

/** 业务成功：code = 0 */
export function ok<T>(data: T): ApiBody<T> {
  return { code: 0, data, message: 'ok' };
}

/** 业务失败：code = 1，data 恒为 null */
export function fail(message: string): ApiBody<null> {
  return { code: 1, data: null, message };
}
