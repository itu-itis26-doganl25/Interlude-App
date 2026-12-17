import { apiClient, listeningOutbox, listeningService } from '@/services';
import { createListeningOutbox, ListeningRejectedError } from '@/services/listeningOutbox';
import type { ListeningReport } from '@/services/listeningService';
import { deferred } from '../helpers/deferred';
import { createMemoryStorage, type MemoryStorage } from '../helpers/memoryStorage';

const KEY = 'interlude.listeningOutbox';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const listen = (songId = 's1'): ListeningReport => ({
  songId,
  roomId: null,
  startedAt: '2026-11-28T10:00:00.000Z',
  durationListenedMs: 40_000,
  skipped: true,
});

const flushTasks = () => new Promise<void>((resolve) => setImmediate(resolve));

let storage: MemoryStorage;
let send: jest.Mock;

beforeEach(() => {
  storage = createMemoryStorage();
  send = jest.fn().mockResolvedValue(undefined);
});

const create = () => createListeningOutbox({ send, storage });
const stored = (): ListeningReport[] => storage.read(KEY) ?? [];
const sentSongs = () => send.mock.calls.map(([event]) => event.songId);

describe('listening outbox: sending', () => {
  it('sends an event with an id and then forgets it', async () => {
    await create().report(listen());
    expect(send).toHaveBeenCalledWith({ ...listen(), eventId: expect.stringMatching(UUID) });
    expect(stored()).toEqual([]);
  });

  it('gives every event its own id', async () => {
    const outbox = create();
    await outbox.report(listen());
    await outbox.report(listen());
    expect(send.mock.calls[0][0].eventId).not.toBe(send.mock.calls[1][0].eventId);
  });

  it('writes the event to the device before sending it', async () => {
    const d = deferred<void>();
    send.mockReturnValue(d.promise);
    const reporting = create().report(listen());
    await flushTasks();
    expect(stored()).toHaveLength(1);
    d.resolve();
    await reporting;
    expect(stored()).toEqual([]);
  });

  it('never rejects and keeps what could not be sent', async () => {
    send.mockRejectedValue(new Error('offline'));
    await expect(create().report(listen())).resolves.toBeUndefined();
    expect(stored()).toHaveLength(1);
  });

  it('retries with the same id', async () => {
    send.mockRejectedValueOnce(new Error('offline'));
    const outbox = create();
    await outbox.report(listen());
    await outbox.flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].eventId).toBe(send.mock.calls[0][0].eventId);
    expect(stored()).toEqual([]);
  });

  it('sends what an earlier run left behind', async () => {
    send.mockRejectedValue(new Error('offline'));
    await create().report(listen('s1'));
    send.mockReset().mockResolvedValue(undefined);
    await create().flush();
    expect(sentSongs()).toEqual(['s1']);
    expect(stored()).toEqual([]);
  });

  it('keeps the order and stops at the first temporary failure', async () => {
    send.mockRejectedValue(new Error('offline'));
    const outbox = create();
    await outbox.report(listen('s1'));
    await outbox.report(listen('s2'));
    send.mockClear();
    await outbox.flush();
    expect(sentSongs()).toEqual(['s1']);
    send.mockClear().mockResolvedValue(undefined);
    await outbox.flush();
    expect(sentSongs()).toEqual(['s1', 's2']);
  });

  it('sends one event at a time, including ones added meanwhile', async () => {
    const d = deferred<void>();
    send.mockReturnValueOnce(d.promise);
    const outbox = create();
    const first = outbox.report(listen('s1'));
    const second = outbox.report(listen('s2'));
    const third = outbox.flush();
    await flushTasks();
    expect(send).toHaveBeenCalledTimes(1);
    d.resolve();
    await Promise.all([first, second, third]);
    expect(sentSongs()).toEqual(['s1', 's2']);
  });

  it('drops an event the server rejects for good and goes on', async () => {
    send.mockRejectedValue(new Error('offline'));
    const outbox = create();
    await outbox.report(listen('s1'));
    await outbox.report(listen('s2'));
    send
      .mockReset()
      .mockRejectedValueOnce(new ListeningRejectedError('invalid'))
      .mockResolvedValue(undefined);
    await outbox.flush();
    expect(sentSongs()).toEqual(['s1', 's2']);
    expect(stored()).toEqual([]);
  });

  it('keeps at most 500 events, dropping the oldest', async () => {
    send.mockRejectedValue(new Error('offline'));
    const outbox = create();
    for (let i = 0; i < 501; i++) await outbox.report(listen(`song-${i}`));
    expect(stored()).toHaveLength(500);
    expect(stored()[0].songId).toBe('song-1');
    expect(stored()[499].songId).toBe('song-500');
  });

  it('still sends when the device store fails', async () => {
    storage.setItem.mockRejectedValue(new Error('disk full'));
    await expect(create().report(listen())).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(['not json', '{"a":1}'])('treats a broken store (%s) as empty', async (raw) => {
    storage.data.set(KEY, raw);
    await create().report(listen('s2'));
    expect(sentSongs()).toEqual(['s2']);
  });
});

describe('listening outbox: signing out', () => {
  it('deletes what is waiting and discards later reports', async () => {
    send.mockRejectedValue(new Error('offline'));
    const outbox = create();
    await outbox.report(listen('s1'));
    await outbox.reset();
    expect(stored()).toEqual([]);
    send.mockClear().mockResolvedValue(undefined);
    await outbox.report(listen('s2'));
    await outbox.flush();
    expect(send).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  it('accepts reports again after the next sign-in', async () => {
    const outbox = create();
    await outbox.reset();
    await outbox.start();
    await outbox.report(listen('s3'));
    expect(sentSongs()).toEqual(['s3']);
  });

  it('flushes when started', async () => {
    send.mockRejectedValueOnce(new Error('offline'));
    const outbox = create();
    await outbox.report(listen('s1'));
    await outbox.start();
    expect(sentSongs()).toEqual(['s1', 's1']);
    expect(stored()).toEqual([]);
  });

  it.each([true, false])('does not bring an event back (send succeeds: %s)', async (succeeds) => {
    const d = deferred<void>();
    send.mockReturnValue(d.promise);
    const outbox = create();
    const reporting = outbox.report(listen());
    await flushTasks();
    await outbox.reset();
    if (succeeds) d.resolve();
    else d.reject(new Error('offline'));
    await reporting;
    expect(stored()).toEqual([]);
  });
});

describe('the app listening service', () => {
  it('reports through the shared outbox', async () => {
    await listeningOutbox.start();
    const spy = jest.spyOn(apiClient, 'request').mockResolvedValue(undefined);
    await listeningService.report(listen('11'));
    await listeningService.reportStart(listen('11'));

    const bodies = spy.mock.calls.map(([, options]) => options?.body);
    expect(bodies).toEqual([
      expect.objectContaining({ client_event_id: expect.stringMatching(UUID), event_type: 'skip' }),
      expect.objectContaining({ event_type: 'play', position_seconds: 0 }),
    ]);
    spy.mockRestore();
  });
});
