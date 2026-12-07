export interface RememberedUsernameState {
  username: string;
  remembered: boolean;
}

export const REMEMBERED_USERNAME_KEY = 'pmh_remember_username';
/** Legacy key that previously stored obfuscated username + password; always purged on upgrade. */
export const LEGACY_REMEMBERED_CREDENTIALS_KEY = 'pmh_remembered_credentials';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

/**
 * Removes legacy password-bearing credential blobs from browser storage.
 */
export function purgeLegacyRememberedCredentials(storage?: StorageLike | null): void {
  const target = getStorage(storage);
  if (!target) return;

  try {
    target.removeItem(LEGACY_REMEMBERED_CREDENTIALS_KEY);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function loadRememberedUsername(storage?: StorageLike | null): RememberedUsernameState {
  const target = getStorage(storage);
  if (!target) {
    return { username: '', remembered: false };
  }

  try {
    // Always purge legacy credential blobs that previously stored obfuscated passwords.
    if (target.getItem(LEGACY_REMEMBERED_CREDENTIALS_KEY) !== null) {
      target.removeItem(LEGACY_REMEMBERED_CREDENTIALS_KEY);
    }

    const savedUsername = target.getItem(REMEMBERED_USERNAME_KEY)?.trim() || '';
    if (savedUsername) {
      return {
        username: savedUsername,
        remembered: true,
      };
    }
  } catch {
    // Ignore storage read errors in restricted environments.
  }

  return { username: '', remembered: false };
}

export function saveRememberedUsername(
  username: string,
  storage?: StorageLike | null,
): void {
  const target = getStorage(storage);
  if (!target) return;

  const trimmedUsername = username.trim();
  if (!trimmedUsername) {
    clearRememberedUsername(target);
    return;
  }

  try {
    target.setItem(REMEMBERED_USERNAME_KEY, trimmedUsername);
    target.removeItem(LEGACY_REMEMBERED_CREDENTIALS_KEY);
  } catch {
    // Ignore storage write errors in restricted environments.
  }
}

export function clearRememberedUsername(storage?: StorageLike | null): void {
  const target = getStorage(storage);
  if (!target) return;

  try {
    target.removeItem(REMEMBERED_USERNAME_KEY);
    target.removeItem(LEGACY_REMEMBERED_CREDENTIALS_KEY);
  } catch {
    // Ignore storage removal errors in restricted environments.
  }
}
