export interface RememberedCredentials {
  username: string;
  password: string;
  remembered: boolean;
}

export const REMEMBERED_CREDENTIALS_KEY = 'pmh_remembered_credentials';
export const LEGACY_REMEMBER_USERNAME_KEY = 'pmh_remember_username';

const PAYLOAD_PREFIX = 'v1:';
const OBFUSCATION_SEED = 'pm-doc-hub::device-credentials::v1';

function getStorage(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null) {
  if (storage !== undefined) return storage;
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

function xorBytes(input: Uint8Array): Uint8Array {
  const key = new TextEncoder().encode(OBFUSCATION_SEED);
  const output = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    output[i] = input[i]! ^ key[i % key.length]!;
  }
  return output;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodePayload(username: string, password: string): string {
  const json = JSON.stringify({ u: username, p: password });
  const encoded = xorBytes(new TextEncoder().encode(json));
  return `${PAYLOAD_PREFIX}${bytesToBase64(encoded)}`;
}

function decodePayload(raw: string): { username: string; password: string } | null {
  if (!raw.startsWith(PAYLOAD_PREFIX)) return null;
  try {
    const bytes = xorBytes(base64ToBytes(raw.slice(PAYLOAD_PREFIX.length)));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      u?: unknown;
      p?: unknown;
    };
    if (typeof parsed.u !== 'string' || typeof parsed.p !== 'string') {
      return null;
    }
    const username = parsed.u.trim();
    if (!username) return null;
    return { username, password: parsed.p };
  } catch {
    return null;
  }
}

export function loadRememberedCredentials(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): RememberedCredentials {
  const target = getStorage(storage);
  if (!target) {
    return { username: '', password: '', remembered: false };
  }

  try {
    const raw = target.getItem(REMEMBERED_CREDENTIALS_KEY);
    if (raw) {
      const decoded = decodePayload(raw);
      if (decoded) {
        return {
          username: decoded.username,
          password: decoded.password,
          remembered: true,
        };
      }
      target.removeItem(REMEMBERED_CREDENTIALS_KEY);
    }

    const legacyUsername = target.getItem(LEGACY_REMEMBER_USERNAME_KEY)?.trim() || '';
    if (legacyUsername) {
      return {
        username: legacyUsername,
        password: '',
        remembered: true,
      };
    }
  } catch {
    // Ignore storage read errors in restricted environments.
  }

  return { username: '', password: '', remembered: false };
}

export function saveRememberedCredentials(
  username: string,
  password: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): void {
  const target = getStorage(storage);
  if (!target) return;

  const trimmedUsername = username.trim();
  if (!trimmedUsername) {
    clearRememberedCredentials(target);
    return;
  }

  try {
    target.setItem(REMEMBERED_CREDENTIALS_KEY, encodePayload(trimmedUsername, password));
    target.removeItem(LEGACY_REMEMBER_USERNAME_KEY);
  } catch {
    // Ignore storage write errors in restricted environments.
  }
}

export function clearRememberedCredentials(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): void {
  const target = getStorage(storage);
  if (!target) return;

  try {
    target.removeItem(REMEMBERED_CREDENTIALS_KEY);
    target.removeItem(LEGACY_REMEMBER_USERNAME_KEY);
  } catch {
    // Ignore storage removal errors in restricted environments.
  }
}

export function syncRememberedPassword(
  username: string,
  newPassword: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): void {
  const trimmedUsername = username.trim();
  if (!trimmedUsername) return;

  const current = loadRememberedCredentials(storage);
  if (current.remembered && current.username === trimmedUsername) {
    saveRememberedCredentials(trimmedUsername, newPassword, storage);
  }
}
