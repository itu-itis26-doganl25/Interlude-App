import { describe, expect, it } from 'vitest';

import {
  appendTracks,
  createQueue,
  currentTrack,
  moveQueue,
  pickRefill,
  playlistToTracks,
  removeTrack,
  shuffleQueue,
  startFromCurrent,
  unshuffleQueue,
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

describe('Shuffle', () => {
  const songs = [1, 2, 3, 4, 5].map((id) => ({ ...first, id, title: `Song ${id}` }));
  const ids = (tracks: readonly PlayerTrack[]) => tracks.map((track) => track.id);

  it('deals only the songs after the current one', () => {
    const queue = createQueue(songs, 2);
    const playing = currentTrack(queue);
    // random() = 0 always swaps with the first remaining song.
    const shuffled = shuffleQueue(queue, () => 0);

    expect(ids(shuffled.tracks)).toEqual([1, 2, 3, 5, 4]);
    expect(shuffled.index).toBe(2);
    expect(currentTrack(shuffled)).toBe(playing);
  });

  it('changes nothing when at most one song is next', () => {
    for (const index of [3, 4]) {
      const queue = createQueue(songs, index);
      expect(shuffleQueue(queue)).toBe(queue);
    }
    const empty = createQueue([]);
    expect(shuffleQueue(empty)).toBe(empty);
  });

  it('puts what is next back in order, leaving played songs and your additions', () => {
    const queue = createQueue(songs);
    const shuffled = shuffleQueue(queue, () => 0); // 1 | 3 4 5 2
    const added = appendTracks(moveQueue(shuffled, 1), [{ ...first, id: 9 }]);
    const refill = { ...first, id: 1 };
    const withRefill = { ...added, tracks: [...added.tracks, refill] };
    const playing = currentTrack(withRefill);

    const restored = unshuffleQueue(withRefill, queue.tracks, new Set([refill]));

    expect(ids(shuffled.tracks)).toEqual([1, 3, 4, 5, 2]);
    expect(ids(restored.tracks)).toEqual([1, 3, 2, 4, 5, 9]);
    expect(restored.index).toBe(1);
    expect(currentTrack(restored)).toBe(playing);
  });

  it('moves the songs before a chosen one after the rest of the list', () => {
    const queue = startFromCurrent(createQueue(songs, 3));
    expect(ids(queue.tracks)).toEqual([4, 5, 1, 2, 3]);
    expect(queue.index).toBe(0);
  });

  it('adds a song that is neither playing nor waiting, unheard ones first', () => {
    // Song 5 is the only one of the list not in the queue at all.
    const queue = createQueue(songs.slice(0, 4), 2);
    expect(pickRefill(queue, songs)?.id).toBe(5);
    // 1 and 2 were played: 2 has only just been, so 1 it is.
    expect(pickRefill(queue, songs.slice(0, 4))?.id).toBe(1);
    // Two songs in turns: the one just played is all there is.
    expect(pickRefill(createQueue(songs.slice(0, 2), 1), songs.slice(0, 2))?.id).toBe(1);
  });

  it('has nothing to add when every song is waiting, or for a song on its own', () => {
    expect(pickRefill(createQueue(songs), songs)).toBeNull();
    expect(pickRefill(createQueue(songs, 3), [songs[0]])).toBeNull();
    expect(pickRefill(createQueue(songs, 3), [])).toBeNull();
  });
});
