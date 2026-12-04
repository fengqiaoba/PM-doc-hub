import crypto from 'node:crypto';
import { SYNC_TOKEN_PREFIX } from '@pm-doc-hub/shared';

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

export function encryptSecret(plain: string, encryptionKey: string): string {
  const key = deriveAesKey(encryptionKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecret(encoded: string, encryptionKey: string): string | null {
  const parts = encoded.split('.');
  if (parts.length !== 3) return null;
  try {
    const key = deriveAesKey(encryptionKey);
    const iv = Buffer.from(parts[0]!, 'base64url');
    const tag = Buffer.from(parts[1]!, 'base64url');
    const ciphertext = Buffer.from(parts[2]!, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generateSyncToken(): { rawToken: string; prefix: string; hash: string } {
  const randomPart = crypto.randomBytes(24).toString('base64url');
  const rawToken = `${SYNC_TOKEN_PREFIX}${randomPart}`;
  const prefix = rawToken.slice(0, 12);
  const hash = sha256Hex(rawToken);
  return { rawToken, prefix, hash };
}

export function generateShareCode(): string {
  return crypto.randomBytes(8).toString('base64url').replace(/[-_]/g, '').slice(0, 10);
}

export function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return `PM-${out.slice(0, 4)}-${out.slice(4)}`;
}
