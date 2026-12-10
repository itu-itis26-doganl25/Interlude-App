import { describe, expect, it } from 'vitest';

import {
  appendTracks,
  createQueue,
  currentTrack,
  moveQueue,
  playlistToTracks,
  removeTrack,
} from '../../src/features/player/queue';

import type { PlayerTrack } from '../../src/features/player/types';
import type { PlaylistItem } from '../../src/features/playlists/api';

const first: PlayerTrack = {
  id: 1,
  title: 'First track',
  artist: { id: 10, username: 'artist' },
  duration_seconds: 180,
};

const second: PlayerTrack = {
  ...first,
  id: 2,
  title: 'Second track',
};

const third: PlayerTrack = {
  ...first,
  id: 3,
  title: 'Third track',
};

describe('Playback queue', () => {
  it('creates an empty queue', () => {
    const queue = createQueue([]);

    expect(queue.index).toBe(-1);
    expect(currentTrack(queue)).toBeNull();
  });

  it('starts playback at the selected index', () => {
    const queue = createQueue([first, second, third], 1);

    expect(currentTrack(queue)).toEqual(second);
  });

  it('clamps invalid starting indices', () => {
    expect(createQueue([first, second], -10).index).toBe(0);
    expect(createQueue([first, second], 10).index).toBe(1);
    expect(createQueue([first, second], NaN).index).toBe(0);
  });

  it('moves to the next track', () => {
    const queue = createQueue([first, second]);

    expect(currentTrack(moveQueue(queue, 1))).toEqual(second);
  });

  it('moves to the previous track', () => {
    const queue = createQueue([first, second], 1);

    expect(currentTrack(moveQueue(queue, -1))).toEqual(first);
  });

  it('does not move outside the queue', () => {
    const queue = createQueue([first]);

    expect(moveQueue(queue, -1)).toBe(queue);
    expect(moveQueue(queue, 1)).toBe(queue);
  });

  it('appends tracks without changing the current index', () => {
    const queue = appendTracks(
      createQueue([first, second], 1),
      [third],
    );

    expect(queue.tracks).toEqual([first, second, third]);
    expect(queue.index).toBe(1);
  });

  it('can enqueue tracks into an empty queue', () => {
    const queue = appendTracks(createQueue([]), [first]);

    expect(currentTrack(queue)).toEqual(first);
  });

  it('preserves duplicate tracks', () => {
    const queue = appendTracks(
      createQueue([first]),
      [first],
    );

    expect(queue.tracks).toEqual([first, first]);
  });

  it('adjusts the index when removing an earlier track', () => {
    const queue = createQueue([first, second, third], 1);
    const updated = removeTrack(queue, 0);

    expect(updated.index).toBe(0);
    expect(currentTrack(updated)).toEqual(second);
  });

  it('removes an upcoming track', () => {
    const queue = createQueue([first, second, third]);

    expect(removeTrack(queue, 2).tracks).toEqual([
      first,
      second,
    ]);
  });

  it('preserves the current track and ignores invalid indices', () => {
    const queue = createQueue([first, second]);

    expect(removeTrack(queue, 0)).toBe(queue);
    expect(removeTrack(queue, -1)).toBe(queue);
    expect(removeTrack(queue, 8)).toBe(queue);
  });

  it('converts playlist items into an ordered playable queue', () => {
    const item = (
      id: number,
      position: number,
      song: PlaylistItem['song'],
      playable = true,
    ): PlaylistItem => ({
      id,
      position,
      song,
      is_playable: playable,
      added_at: '',
    });

    const items = [
      item(1, 3, second as PlaylistItem['song']),
      item(2, 1, first as PlaylistItem['song']),
      item(3, 2, null, false),
      item(4, 4, third as PlaylistItem['song'], false),
      item(5, 5, first as PlaylistItem['song']),
    ];

    expect(playlistToTracks(items)).toEqual([
      first,
      second,
      first,
    ]);
  });
});
