import { describe, expect, it } from 'vitest';
import {
  LEGACY_REMEMBER_USERNAME_KEY,
  REMEMBERED_CREDENTIALS_KEY,
  clearRememberedCredentials,
  loadRememberedCredentials,
  saveRememberedCredentials,
  syncRememberedPassword,
} from '../src/lib/remembered-credentials';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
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

describe('remembered-credentials', () => {
  it('returns empty state when nothing is saved', () => {
    const storage = createMemoryStorage();
    expect(loadRememberedCredentials(storage)).toEqual({
      username: '',
      password: '',
      remembered: false,
    });
  });

  it('saves and loads username and password including unicode characters', () => {
    const storage = createMemoryStorage();
    saveRememberedCredentials('  alice  ', 'P@ssw0rd!密码🔑', storage);

    const raw = storage.getItem(REMEMBERED_CREDENTIALS_KEY);
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('P@ssw0rd');

    expect(loadRememberedCredentials(storage)).toEqual({
      username: 'alice',
      password: 'P@ssw0rd!密码🔑',
      remembered: true,
    });
  });

  it('migrates legacy remembered username and cleans it up on save', () => {
    const storage = createMemoryStorage();
    storage.setItem(LEGACY_REMEMBER_USERNAME_KEY, 'admin');

    expect(loadRememberedCredentials(storage)).toEqual({
      username: 'admin',
      password: '',
      remembered: true,
    });

    saveRememberedCredentials('admin', 'secret1234', storage);
    expect(storage.getItem(LEGACY_REMEMBER_USERNAME_KEY)).toBeNull();
    expect(loadRememberedCredentials(storage)).toEqual({
      username: 'admin',
      password: 'secret1234',
      remembered: true,
    });
  });

  it('clears both current and legacy keys', () => {
    const storage = createMemoryStorage();
    storage.setItem(LEGACY_REMEMBER_USERNAME_KEY, 'admin');
    saveRememberedCredentials('alice', 'secret1234', storage);

    clearRememberedCredentials(storage);
    expect(storage.getItem(REMEMBERED_CREDENTIALS_KEY)).toBeNull();
    expect(storage.getItem(LEGACY_REMEMBER_USERNAME_KEY)).toBeNull();
    expect(loadRememberedCredentials(storage)).toEqual({
      username: '',
      password: '',
      remembered: false,
    });
  });

  it('recovers cleanly from corrupted stored payload', () => {
    const storage = createMemoryStorage();
    storage.setItem(REMEMBERED_CREDENTIALS_KEY, 'v1:not-valid-base64!!!');

    expect(loadRememberedCredentials(storage)).toEqual({
      username: '',
      password: '',
      remembered: false,
    });
    expect(storage.getItem(REMEMBERED_CREDENTIALS_KEY)).toBeNull();
  });

  it('syncs updated password only when the same username is remembered', () => {
    const storage = createMemoryStorage();
    saveRememberedCredentials('alice', 'old-pass-123', storage);

    syncRememberedPassword('bob', 'bob-new-pass', storage);
    expect(loadRememberedCredentials(storage).password).toBe('old-pass-123');

    syncRememberedPassword('alice', 'new-pass-456', storage);
    expect(loadRememberedCredentials(storage)).toEqual({
      username: 'alice',
      password: 'new-pass-456',
      remembered: true,
    });
  });
});
