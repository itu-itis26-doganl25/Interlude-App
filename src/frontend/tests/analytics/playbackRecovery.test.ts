import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAnalyticsStorage,
  clearResumePoint,
  loadResumePoint,
  recoveryKey,
  saveResumePoint,
  type PlayerState,
} from '../../src/lib/analytics/playbackRecovery';
import { pendingEventsKey } from '../../src/lib/analytics/eventQueue';
import { memoryStorage } from './memoryStorage';

const USER = 7;
const NOW = () => new Date('2026-11-28T10:00:00Z');
const STATE: PlayerState = {
  song: 12,
  position_seconds: 95.7,
  queue: [10, 12, 14],
  queue_index: 1,
  shuffle: false,
  repeat: 'all',
  autoplay: true,
};

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('device-side playback recovery (FR-53)', () => {
  it('resumes the same track, position, queue and modes after a restart', () => {
    saveResumePoint(USER, STATE, NOW);

    expect(loadResumePoint(USER)).toEqual({
      ...STATE,
      position_seconds: 95,
      updated_at: '2026-11-28T10:00:00.000Z',
    });
  });

  it('never calls the server', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    saveResumePoint(USER, STATE, NOW);
    loadResumePoint(USER);
    clearResumePoint(USER);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the latest save', () => {
    saveResumePoint(USER, STATE, NOW);
    saveResumePoint(USER, { ...STATE, song: 14, queue_index: 2, position_seconds: 3 }, NOW);

    expect(loadResumePoint(USER)).toMatchObject({ song: 14, queue_index: 2, position_seconds: 3 });
  });

  it('returns null when there is nothing to resume', () => {
    expect(loadResumePoint(USER)).toBeNull();
  });

  it.each([
    ['not JSON', '{oops'],
    ['missing fields', JSON.stringify({ song: 1 })],
    ['bad repeat mode', JSON.stringify({ ...STATE, repeat: 'twice', updated_at: 'x' })],
    ['bad queue', JSON.stringify({ ...STATE, queue: ['a'], updated_at: 'x' })],
  ])('ignores a corrupted entry (%s)', (_name, raw) => {
    localStorage.setItem(recoveryKey(USER), raw);

    expect(loadResumePoint(USER)).toBeNull();
  });

  it('keeps resume points per user', () => {
    saveResumePoint('alice', STATE, NOW);

    expect(loadResumePoint('bob')).toBeNull();
    expect(loadResumePoint('alice')).not.toBeNull();
  });

  it('can be cleared', () => {
    saveResumePoint(USER, STATE, NOW);
    clearResumePoint(USER);

    expect(loadResumePoint(USER)).toBeNull();
  });

  it('does not throw when storage is unusable', () => {
    vi.stubGlobal('localStorage', {});

    expect(() => saveResumePoint(USER, STATE, NOW)).not.toThrow();
    expect(loadResumePoint(USER)).toBeNull();
  });

  it('removes pending events and the resume point on logout, for that user only', () => {
    saveResumePoint(USER, STATE, NOW);
    saveResumePoint('other', STATE, NOW);
    localStorage.setItem(pendingEventsKey(USER), '[]');

    clearAnalyticsStorage(USER);

    expect(localStorage.getItem(pendingEventsKey(USER))).toBeNull();
    expect(loadResumePoint(USER)).toBeNull();
    expect(loadResumePoint('other')).not.toBeNull();
  });
});
