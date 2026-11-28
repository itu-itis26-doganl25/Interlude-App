import Storage from 'expo-sqlite/kv-store';

/** Small values kept on the device between app launches. */
export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export const keyValueStorage: KeyValueStorage = {
  getItem: (key) => Storage.getItem(key),
  async setItem(key, value) {
    await Storage.setItem(key, value);
  },
  async removeItem(key) {
    await Storage.removeItem(key);
  },
};
