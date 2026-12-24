import type { KeyValueStorage } from '@/services/storageService';

/** A device store whose content the test can read and seed. */
export function createMemoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  const storage = {
    data,
    getItem: jest.fn(async (key: string) => data.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      data.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      data.delete(key);
    }),
    /** The parsed JSON under `key`, or null. */
    read: (key: string) => JSON.parse(data.get(key) ?? 'null'),
  };
  return storage satisfies KeyValueStorage & Record<string, unknown>;
}

export type MemoryStorage = ReturnType<typeof createMemoryStorage>;
