import { describe, expect, it } from 'vitest';
import {
  LEGACY_REMEMBERED_CREDENTIALS_KEY,
  REMEMBERED_USERNAME_KEY,
  clearRememberedUsername,
  loadRememberedUsername,
  purgeLegacyRememberedCredentials,
  saveRememberedUsername,
} from '../src/lib/remembered-credentials';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

describe('remembered-credentials (username-only)', () => {
  it('returns empty state when storage is empty', () => {
    const storage = createMemoryStorage();
    expect(loadRememberedUsername(storage)).toEqual({
      username: '',
      remembered: false,
    });
  });

  it('persists only trimmed username and never stores passwords or legacy credential keys', () => {
    const storage = createMemoryStorage();
    saveRememberedUsername('  alice  ', storage);

    expect(storage.getItem(REMEMBERED_USERNAME_KEY)).toBe('alice');
    expect(storage.getItem(LEGACY_REMEMBERED_CREDENTIALS_KEY)).toBeNull();
    expect(loadRememberedUsername(storage)).toEqual({
      username: 'alice',
      remembered: true,
    });
  });

  it('purges legacy password-bearing credential blobs on load and explicit upgrade purge', () => {
    const storage = createMemoryStorage();
    storage.setItem(LEGACY_REMEMBERED_CREDENTIALS_KEY, 'v1:b2xkLXBhc3N3b3Jk');

    expect(loadRememberedUsername(storage)).toEqual({
      username: '',
      remembered: false,
    });
    expect(storage.getItem(LEGACY_REMEMBERED_CREDENTIALS_KEY)).toBeNull();

    storage.setItem(LEGACY_REMEMBERED_CREDENTIALS_KEY, 'v1:YW5vdGhlcg==');
    purgeLegacyRememberedCredentials(storage);
    expect(storage.getItem(LEGACY_REMEMBERED_CREDENTIALS_KEY)).toBeNull();
  });

  it('clears both username and legacy credential keys', () => {
    const storage = createMemoryStorage();
    storage.setItem(LEGACY_REMEMBERED_CREDENTIALS_KEY, 'v1:legacy');
    saveRememberedUsername('alice', storage);
    clearRememberedUsername(storage);

    expect(storage.getItem(REMEMBERED_USERNAME_KEY)).toBeNull();
    expect(storage.getItem(LEGACY_REMEMBERED_CREDENTIALS_KEY)).toBeNull();
    expect(loadRememberedUsername(storage)).toEqual({
      username: '',
      remembered: false,
    });
  });

  it('clears stored username when saving blank username', () => {
    const storage = createMemoryStorage();
    saveRememberedUsername('alice', storage);
    saveRememberedUsername('   ', storage);
    expect(storage.getItem(REMEMBERED_USERNAME_KEY)).toBeNull();
  });
});
