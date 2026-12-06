import { keyValueStorage } from '@/services/storageService';

describe('keyValueStorage', () => {
  it('writes, reads and removes values', async () => {
    await expect(keyValueStorage.getItem('k')).resolves.toBeNull();
    await keyValueStorage.setItem('k', 'v');
    await expect(keyValueStorage.getItem('k')).resolves.toBe('v');
    await keyValueStorage.removeItem('k');
    await expect(keyValueStorage.getItem('k')).resolves.toBeNull();
  });
});
