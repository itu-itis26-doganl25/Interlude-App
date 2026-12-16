/** A scripted `fetch`: each call takes the next queued answer. */

export interface FetchCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  signal?: AbortSignal;
}

type Answer = (call: FetchCall) => Promise<unknown>;

const response = (status: number, text: string) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => text,
});

export function createFakeFetch() {
  const queue: Answer[] = [];
  const calls: FetchCall[] = [];

  const fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    const call: FetchCall = {
      url,
      method: init.method ?? 'GET',
      headers: (init.headers ?? {}) as Record<string, string>,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
      signal: init.signal ?? undefined,
    };
    calls.push(call);
    const answer = queue.shift();
    if (!answer) throw new Error(`Unexpected request: ${call.method} ${call.url}`);
    return answer(call);
  });

  const api = {
    fetch: fetch as unknown as typeof globalThis.fetch,
    calls,
    json(status: number, body: unknown) {
      queue.push(async () => response(status, JSON.stringify(body)));
      return api;
    },
    text(status: number, body: string) {
      queue.push(async () => response(status, body));
      return api;
    },
    empty(status = 204) {
      queue.push(async () => response(status, ''));
      return api;
    },
    error(status: number, code: string, message = code, fields?: Record<string, string[]>) {
      return api.json(status, { error: { code, message, ...(fields && { fields }) } });
    },
    offline() {
      queue.push(async () => {
        throw new TypeError('Network request failed');
      });
      return api;
    },
    /** Never answers; rejects only when the request is aborted. */
    hang() {
      queue.push(
        (call) =>
          new Promise((_, reject) => {
            call.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
          }),
      );
      return api;
    },
    /** Answers when the promise resolves. */
    later(promise: Promise<{ status: number; body: unknown }>) {
      queue.push(async () => {
        const { status, body } = await promise;
        return response(status, JSON.stringify(body));
      });
      return api;
    },
    answer(handler: (call: FetchCall) => { status: number; body: unknown }) {
      queue.push(async (call) => {
        const { status, body } = handler(call);
        return response(status, JSON.stringify(body));
      });
      return api;
    },
  };

  return api;
}
