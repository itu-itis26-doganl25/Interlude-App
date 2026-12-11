// Owner: B (Lara Doğan). Streaming API integration (WBS-8.2).
// Backend dependency: WBS-8.1 (#54).

import { api } from '../../lib/api/client';
import type { PlayerTrack, StreamResolver } from './types';

export const MAX_BATCH_SONGS = 50;

export interface StreamAccess {
  url: string;
  expiresAt: number;
}

export interface BatchStreamItem extends StreamAccess {
  song: PlayerTrack;
}

export interface BatchStreamAccess {
  results: BatchStreamItem[];
  unavailable: number[];
}

function isValidSongId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

function parseStreamAccess(response: unknown): StreamAccess {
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

function parseTrack(value: unknown): PlayerTrack {
  const song = value as Partial<PlayerTrack> | null;

  if (
    !song ||
    typeof song.id !== 'number' ||
    !isValidSongId(song.id) ||
    typeof song.title !== 'string' ||
    !song.artist ||
    typeof song.artist.id !== 'number' ||
    !isValidSongId(song.artist.id) ||
    typeof song.artist.username !== 'string' ||
    (
      song.duration_seconds !== null &&
      (
        typeof song.duration_seconds !== 'number' ||
        !Number.isFinite(song.duration_seconds) ||
        song.duration_seconds < 0
      )
    ) ||
    (
      song.cover !== undefined &&
      song.cover !== null &&
      typeof song.cover !== 'string'
    )
  ) {
    throw new Error('Invalid streaming track.');
  }

  return song as PlayerTrack;
}

export async function getStreamAccess(
  songId: number,
  signal?: AbortSignal,
): Promise<StreamAccess> {
  if (!isValidSongId(songId)) {
    throw new Error('Invalid song ID.');
  }

  const response = await api.get<unknown>(
    `catalogue/songs/${songId}/stream/`,
    {
      signal,
      cache: 'no-store',
    },
  );

  return parseStreamAccess(response);
}

export async function getBatchStreamAccess(
  songIds: readonly number[],
  signal?: AbortSignal,
): Promise<BatchStreamAccess> {
  if (!songIds.every(isValidSongId)) {
    throw new Error('Invalid song ID.');
  }

  const ids = [...new Set(songIds)];

  if (ids.length === 0) {
    return { results: [], unavailable: [] };
  }

  if (ids.length > MAX_BATCH_SONGS) {
    throw new Error('Too many songs in streaming batch.');
  }

  const response = await api.post<unknown>(
    'stream-urls/',
    { song_ids: ids },
    {
      signal,
      cache: 'no-store',
    },
  );

  if (!response || typeof response !== 'object') {
    throw new Error('Invalid batch streaming response.');
  }

  const data = response as Record<string, unknown>;

  if (
    !Array.isArray(data.results) ||
    !Array.isArray(data.unavailable)
  ) {
    throw new Error('Invalid batch streaming response.');
  }

  const requested = new Set(ids);
  const resolved = new Map<number, BatchStreamItem>();
  const unavailable = new Set<number>();

  for (const item of data.results) {
    const song = parseTrack(item?.song);

    if (
      !requested.has(song.id) ||
      resolved.has(song.id)
    ) {
      throw new Error('Invalid batch streaming response.');
    }

    resolved.set(song.id, {
      song,
      ...parseStreamAccess(item),
    });
  }

  for (const id of data.unavailable) {
    if (
      !isValidSongId(id) ||
      !requested.has(id) ||
      resolved.has(id) ||
      unavailable.has(id)
    ) {
      throw new Error('Invalid batch streaming response.');
    }

    unavailable.add(id);
  }

  if (resolved.size + unavailable.size !== ids.length) {
    throw new Error('Incomplete batch streaming response.');
  }

  return {
    results: ids.flatMap((id) => {
      const item = resolved.get(id);
      return item ? [item] : [];
    }),
    unavailable: ids.filter((id) => unavailable.has(id)),
  };
}

export const resolveStream: StreamResolver = async (
  songId,
  signal,
) => {
  const access = await getStreamAccess(songId, signal);
  return access.url;
};