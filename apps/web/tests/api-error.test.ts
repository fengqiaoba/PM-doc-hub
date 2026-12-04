import { describe, expect, it } from 'vitest';
import {
  ApiError,
  getHttpStatusFallbackMessage,
  normalizeFetchError,
} from '../src/lib/api';

describe('api error localization', () => {
  it('converts native browser fetch failures into Chinese ApiError', () => {
    const chromeErr = normalizeFetchError(new TypeError('Failed to fetch'), true);
    expect(chromeErr).toBeInstanceOf(ApiError);
    expect(chromeErr.code).toBe('NETWORK_ERROR');
    expect(chromeErr.message).toBe('无法连接到服务器，请确认服务已启动或稍后重试');

    const safariErr = normalizeFetchError(new TypeError('Load failed'), true);
    expect(safariErr.code).toBe('NETWORK_ERROR');
    expect(safariErr.message).toBe('无法连接到服务器，请确认服务已启动或稍后重试');
  });

  it('distinguishes offline and abort errors in Chinese', () => {
    const offlineErr = normalizeFetchError(new TypeError('Failed to fetch'), false);
    expect(offlineErr.code).toBe('OFFLINE');
    expect(offlineErr.message).toContain('网络已断开');

    const abortError = new Error('The user aborted a request.');
    abortError.name = 'AbortError';
    const normalizedAbort = normalizeFetchError(abortError, true);
    expect(normalizedAbort.code).toBe('ABORT_ERROR');
    expect(normalizedAbort.message).toContain('超时或被取消');
  });

  it('preserves existing ApiError instances', () => {
    const existing = new ApiError('分组名称已存在', 409, 'CONFLICT');
    expect(normalizeFetchError(existing, true)).toBe(existing);
  });

  it('returns friendly Chinese fallback messages for HTTP error statuses', () => {
    expect(getHttpStatusFallbackMessage(401)).toContain('重新登录');
    expect(getHttpStatusFallbackMessage(403)).toContain('没有权限');
    expect(getHttpStatusFallbackMessage(502)).toContain('服务暂时不可用');
    expect(getHttpStatusFallbackMessage(500)).toContain('服务器异常 (500)');
  });
});
