import { describe, expect, it } from 'vitest';
import { createGroupSchema, registerSchema, updateShareSchema } from '../src/schemas.js';
import { formatBytes, normalizeBasePath, sanitizeDownloadFilename } from '../src/format.js';

describe('schemas and formatters', () => {
  it('validates group creation with default color', () => {
    const parsed = createGroupSchema.parse({ name: '核心交易' });
    expect(parsed.color).toBe('');
    const colored = createGroupSchema.parse({ name: '订单', color: '#1e3a8a' });
    expect(colored.color).toBe('#1E3A8A');
  });

  it('rejects weak register password and invalid username', () => {
    expect(() =>
      registerSchema.parse({
        username: 'a',
        displayName: 'Test',
        password: '123',
        inviteCode: 'INV01',
      }),
    ).toThrow();
  });

  it('accepts nullable share expiry and password reset', () => {
    const parsed = updateShareSchema.parse({
      shareEnabled: true,
      shareExpiresAt: null,
      resetCode: true,
    });
    expect(parsed.shareEnabled).toBe(true);
    expect(parsed.resetCode).toBe(true);
  });

  it('formats bytes, base paths, and download filenames', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.50 KB');
    expect(normalizeBasePath('/pm-hub/')).toBe('/pm-hub');
    expect(normalizeBasePath('/')).toBe('');
    expect(sanitizeDownloadFilename('需求/文档:v1.md')).toBe('需求_文档_v1.md');
  });
});
