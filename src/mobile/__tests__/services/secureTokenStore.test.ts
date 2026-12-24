import * as SecureStore from 'expo-secure-store';
import { createSecureTokenStore } from '@/services/secureTokenStore';

const KEY = 'interlude.tokens';
const tokens = { access: 'a', refresh: 'r' };
const secure = jest.mocked(SecureStore);

describe('secureTokenStore', () => {
  const store = createSecureTokenStore();

  it('has no tokens at first', async () => {
    await expect(store.read()).resolves.toBeNull();
  });

  it('keeps the tokens in the secure store', async () => {
    await store.write(tokens);
    expect(secure.setItemAsync).toHaveBeenCalledWith(KEY, JSON.stringify(tokens));
    await expect(store.read()).resolves.toEqual(tokens);
  });

  it('removes them', async () => {
    await store.write(tokens);
    await store.clear();
    expect(secure.deleteItemAsync).toHaveBeenCalledWith(KEY);
    await expect(store.read()).resolves.toBeNull();
  });

  it.each(['not json', '{"access":"a"}', 'null'])(
    'treats %p as no session and removes it',
    async (value) => {
      await SecureStore.setItemAsync(KEY, value);
      await expect(store.read()).resolves.toBeNull();
      expect(secure.deleteItemAsync).toHaveBeenCalledWith(KEY);
    },
  );

  it('treats a read error as no session and removes the entry', async () => {
    secure.getItemAsync.mockRejectedValueOnce(new Error('cannot decrypt'));
    await expect(store.read()).resolves.toBeNull();
    expect(secure.deleteItemAsync).toHaveBeenCalledWith(KEY);
  });

  it('still answers when removing also fails', async () => {
    secure.getItemAsync.mockRejectedValueOnce(new Error('cannot decrypt'));
    secure.deleteItemAsync.mockRejectedValueOnce(new Error('locked'));
    await expect(store.read()).resolves.toBeNull();
  });
});
