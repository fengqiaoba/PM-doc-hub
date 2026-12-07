declare global {
  interface Window {
    __BASE_PATH__?: string;
  }
}

export function getBasePath(): string {
  const raw = window.__BASE_PATH__ || '';
  if (!raw || raw === '/') return '';
  return raw.endsWith('/') ? raw.slice(0, -1) : raw;
}

export function withBasePath(path: string): string {
  const bp = getBasePath();
  if (!path.startsWith('/')) return `${bp}/${path}`;
  return `${bp}${path}`;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getHttpStatusFallbackMessage(status: number): string {
  switch (status) {
    case 401:
      return '登录状态已失效，请重新登录';
    case 403:
      return '没有权限执行此操作';
    case 404:
      return '请求的资源不存在或已被删除';
    case 408:
      return '请求超时，请稍后重试';
    case 413:
      return '上传的文件超出服务器大小限制';
    case 429:
      return '操作过于频繁，请稍后再试';
    case 502:
    case 503:
    case 504:
      return '服务暂时不可用或正在重启，请稍后重试';
    default:
      return status >= 500 ? `服务器异常 (${status})，请稍后重试` : `请求失败 (${status})`;
  }
}

export function normalizeFetchError(err: unknown, isOnline?: boolean): ApiError {
  if (err instanceof ApiError) return err;

  const online =
    isOnline ?? (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true);

  if (!online) {
    return new ApiError('当前网络已断开，请检查网络连接后重试', 0, 'OFFLINE');
  }

  if (err instanceof Error && err.name === 'AbortError') {
    return new ApiError('请求已超时或被取消，请稍后重试', 0, 'ABORT_ERROR');
  }

  return new ApiError('无法连接到服务器，请确认服务已启动或稍后重试', 0, 'NETWORK_ERROR');
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const url = withBasePath(path);
  const headers = new Headers(options.headers);
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(url, {
      credentials: 'include',
      ...options,
      headers,
    });
  } catch (err) {
    throw normalizeFetchError(err);
  }

  if (!response.ok) {
    let errorMessage = getHttpStatusFallbackMessage(response.status);
    let code: string | undefined;
    try {
      const data = (await response.json()) as { error?: string; code?: string };
      if (data.error) errorMessage = data.error;
      if (data.code) code = data.code;
    } catch {
      // ignore non-json error response
    }
    throw new ApiError(errorMessage, response.status, code);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError('服务器返回数据格式异常，请稍后重试', response.status, 'INVALID_JSON');
  }
}

export function apiGet<T>(path: string, options: RequestInit = {}): Promise<T> {
  return apiRequest<T>(path, { ...options, method: 'GET' });
}

export function apiPost<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: 'POST',
    body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: 'PATCH',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export function apiDelete<T>(path: string): Promise<T> {
  return apiRequest<T>(path, { method: 'DELETE' });
}
