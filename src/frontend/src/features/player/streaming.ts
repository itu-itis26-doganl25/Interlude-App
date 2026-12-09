// Owner: B (Lara Doğan). Streaming API integration (WBS-8.2).
// Backend dependency: WBS-8.1 (#54).

import { api } from '../../lib/api/client';
import type { StreamResolver } from './types';

export interface StreamAccess {
  url: string;
  expiresAt: number;
}

export async function getStreamAccess(
  songId: number,
  signal?: AbortSignal,
): Promise<StreamAccess> {
  if (!Number.isSafeInteger(songId) || songId <= 0) {
    throw new Error('Invalid song ID.');
  }

  const response = await api.get<unknown>(
    `catalogue/songs/${songId}/stream/`,
    {
      signal,
      cache: 'no-store',
    },
  );

  if (!response || typeof response !== 'object') {
    throw new Error('Invalid streaming response.');
  }

  const data = response as Record<string, unknown>;
  const url = data.stream_url ?? data.url;

  if (typeof url !== 'string' || !url.trim()) {
    throw new Error('Missing stream URL.');
  }

  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Invalid stream URL.');
  }

  if (
    !['https:', 'http:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error('Invalid stream URL.');
  }

  const expiresAt = typeof data.expires_at === 'string'
    ? Date.parse(data.expires_at)
    : NaN;

  if (!Number.isFinite(expiresAt)) {
    throw new Error('Invalid stream expiration.');
  }

  if (expiresAt <= Date.now()) {
    throw new Error('Stream URL has expired.');
  }

  return { url, expiresAt };
}

export const resolveStream: StreamResolver = async (
  songId,
  signal,
) => {
  const access = await getStreamAccess(songId, signal);
  return access.url;
};
