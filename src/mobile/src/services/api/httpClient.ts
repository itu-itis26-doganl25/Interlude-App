/** The only place that talks HTTP. No expo or react-native imports, so the web can use it too. */
import { ApiError } from './errors';
import type { Tokens, TokenStore } from './tokenStore';

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined>;
  /** Sent as JSON; FormData is sent as it is. */
  body?: unknown;
  /** false: no token is sent and a 401 is not answered with a refresh. */
  auth?: boolean;
  /** For slow requests such as uploads. */
  timeoutMs?: number;
}

export interface HttpClient {
  /** `path` is relative to /api/, for example 'auth/me/'. */
  request<T>(path: string, options?: RequestOptions): Promise<T>;
  /**
   * For connections that carry the token themselves. Pass the token the server refused
   * to get a new one. null without a session.
   */
  accessToken(refused?: string): Promise<string | null>;
  /** Called when the server no longer accepts the refresh token. */
  onSessionExpired(listener: () => void): () => void;
}

interface Answer {
  ok: boolean;
  status: number;
  text: string;
}

const TIMEOUT_MS = 30_000;

export function createHttpClient({
  baseUrl,
  tokens,
  fetch: fetchImpl = (input, init) => globalThis.fetch(input, init),
  timeoutMs = TIMEOUT_MS,
}: {
  /** The server's address without /api. */
  baseUrl: string | undefined;
  tokens: TokenStore;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}): HttpClient {
  const expiredListeners = new Set<() => void>();
  let renewing: Promise<Tokens | null> | null = null;

  async function send(
    path: string,
    { method = 'GET', query, body, timeoutMs: limit = timeoutMs }: RequestOptions,
    access?: string,
  ): Promise<Answer> {
    if (!baseUrl) {
      throw new ApiError(null, 'config', 'The server address is not set (EXPO_PUBLIC_API_URL).');
    }
    const search = Object.entries(query ?? {})
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
      .join('&');
    const url = `${baseUrl.replace(/\/+$/, '')}/api/${path}${search ? `?${search}` : ''}`;

    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (access) headers.Authorization = `Bearer ${access}`;
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, limit);
    try {
      const response = await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
        signal: controller.signal,
      });
      return { ok: response.ok, status: response.status, text: await response.text() };
    } catch {
      throw timedOut
        ? new ApiError(null, 'timeout', 'The server took too long to answer.')
        : new ApiError(null, 'network', 'Could not reach the server.');
    } finally {
      clearTimeout(timer);
    }
  }

  async function refresh(current: Tokens): Promise<Tokens | null> {
    const answer = await send('auth/token/refresh/', {
      method: 'POST',
      body: { refresh: current.refresh },
    });
    // Signed out, or signed in again, while we were waiting: leave the store alone.
    const latest = await tokens.read();
    if (latest?.refresh !== current.refresh) return null;

    if (answer.status === 400 || answer.status === 401) {
      await tokens.clear();
      expiredListeners.forEach((listener) => listener());
      return null;
    }
    const next = parse<Tokens>(answer);
    const renewed = { access: next.access, refresh: next.refresh };
    await tokens.write(renewed);
    return renewed;
  }

  /**
   * Tokens to retry with after `used` was refused, or null when there is no session.
   * One at a time: the server rotates refresh tokens, so a second refresh with the same
   * one would be rejected and end the session.
   */
  function renew(used: Tokens): Promise<Tokens | null> {
    if (!renewing) {
      renewing = (async () => {
        const current = await tokens.read();
        if (!current) return null;
        return current.access !== used.access ? current : refresh(current);
      })().finally(() => {
        renewing = null;
      });
    }
    return renewing;
  }

  return {
    async request<T>(path: string, options: RequestOptions = {}) {
      const used = options.auth === false ? null : await tokens.read();
      let answer = await send(path, options, used?.access);
      if (answer.status === 401 && used) {
        const next = await renew(used);
        if (next) answer = await send(path, options, next.access);
      }
      return parse<T>(answer);
    },

    async accessToken(refused) {
      const current = await tokens.read();
      if (!current) return null;
      if (refused === undefined || current.access !== refused) return current.access;
      return (await renew(current))?.access ?? null;
    },

    onSessionExpired(listener) {
      expiredListeners.add(listener);
      return () => {
        expiredListeners.delete(listener);
      };
    },
  };
}

/** The body of a successful answer; otherwise throws what the server said. */
function parse<T>({ ok, status, text }: Answer): T {
  let body: unknown;
  let isJson = true;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    isJson = false;
  }

  if (ok) {
    if (!isJson) {
      throw new ApiError(status, 'invalid_response', 'The server sent an unexpected answer.');
    }
    return body as T;
  }

  // Normally {"error": {code, message, fields?}}; some places answer with DRF's "detail".
  const data = (isJson ? body : undefined) as
    | {
        error?: { code?: string; message?: string; fields?: Record<string, string[]> };
        detail?: string;
        code?: string;
      }
    | undefined;
  throw new ApiError(
    status,
    data?.error?.code ?? data?.code ?? 'http_error',
    data?.error?.message ?? data?.detail ?? `Request failed (${status}).`,
    data?.error?.fields,
  );
}
