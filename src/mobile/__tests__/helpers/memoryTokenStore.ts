import type { Tokens, TokenStore } from '@/services/api/tokenStore';

export function createMemoryTokenStore(initial: Tokens | null = null) {
  let value = initial;
  const store = {
    read: jest.fn(async () => value),
    write: jest.fn(async (tokens: Tokens) => {
      value = tokens;
    }),
    clear: jest.fn(async () => {
      value = null;
    }),
    /** What is stored right now. */
    current: () => value,
  };
  return store satisfies TokenStore & Record<string, unknown>;
}
