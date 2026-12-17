import { createHttpClient } from '@/services/api/httpClient';
import { createApiListeningService } from '@/services/api/listeningApi';
import { ListeningRejectedError } from '@/services/listeningOutbox';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

const listen = {
  eventId: 'b1c2d3e4-0000-4000-8000-000000000000',
  songId: '11',
  roomId: null,
  startedAt: '2026-12-16T12:00:00.000Z',
  durationListenedMs: 45_900,
  skipped: true,
};

function setup() {
  const server = createFakeFetch();
  const http = createHttpClient({
    baseUrl: 'https://api.test',
    tokens: createMemoryTokenStore({ access: 'a', refresh: 'r' }),
    fetch: server.fetch,
  });
  const names = { resolve: jest.fn(async () => new Map([[3, 'Nova Wave']])) };
  return { server, listening: createApiListeningService(http, names) };
}

describe('send', () => {
  it('reports a skip with the position reached', async () => {
    const { server, listening } = setup();
    server.json(201, {});

    await listening.send(listen);

    expect(server.calls[0]).toMatchObject({
      url: 'https://api.test/api/analytics/events/',
      method: 'POST',
      body: {
        client_event_id: listen.eventId,
        song: 11,
        event_type: 'skip',
        position_seconds: 45,
        room: null,
      },
    });
  });

  it.each([
    [{ skipped: false }, 'complete'],
    [{ started: true as const, skipped: false, durationListenedMs: 0 }, 'play'],
  ])('reports %p as %s', async (patch, type) => {
    const { server, listening } = setup();
    server.json(200, {});
    await listening.send({ ...listen, roomId: '4', ...patch });
    expect(server.calls[0].body).toMatchObject({ event_type: type, room: 4 });
  });

  it.each([400, 403, 404])('gives up on an event refused with %d', async (status) => {
    const { server, listening } = setup();
    server.error(status, 'x');
    await expect(listening.send(listen)).rejects.toBeInstanceOf(ListeningRejectedError);
  });

  it.each([429, 503])('keeps an event for later after %d', async (status) => {
    const { server, listening } = setup();
    server.error(status, 'x');
    await expect(listening.send(listen)).rejects.not.toBeInstanceOf(ListeningRejectedError);
  });

  it('keeps an event for later when offline', async () => {
    const { server, listening } = setup();
    server.offline();
    await expect(listening.send(listen)).rejects.not.toBeInstanceOf(ListeningRejectedError);
  });

  it('drops a song id the server cannot have', async () => {
    const { server, listening } = setup();
    await expect(listening.send({ ...listen, songId: 's1' })).rejects.toBeInstanceOf(
      ListeningRejectedError,
    );
    expect(server.calls).toHaveLength(0);
  });
});

describe('getHistory', () => {
  const item = {
    id: 8,
    played_at: '2026-12-16T11:00:00Z',
    context: 'solo',
    song: {
      id: 11,
      title: 'Midnight Static',
      artist: { id: 3, username: 'nova_01' },
      album: null,
      cover: null,
      duration_seconds: 60,
    },
  };

  it('maps a page and keeps the cursor of the next one', async () => {
    const { server, listening } = setup();
    server.json(200, {
      next: 'http://internal/api/analytics/history/?cursor=cD0yMDI2%3D%3D',
      results: [item],
    });

    const page = await listening.getHistory();

    expect(server.calls[0].url).toBe('https://api.test/api/analytics/history/');
    expect(page.nextCursor).toBe('cD0yMDI2==');
    expect(page.items[0]).toMatchObject({
      id: '8',
      startedAt: '2026-12-16T11:00:00Z',
      durationListenedMs: 60_000,
      skipped: false,
      roomId: null,
      song: { id: '11', artistName: 'Nova Wave' },
    });
  });

  it('marks a listen that happened in a room', async () => {
    const { server, listening } = setup();
    server.json(200, { next: null, results: [{ ...item, context: 'room' }] });
    const page = await listening.getHistory();
    expect(page.items[0].inRoom).toBe(true);
  });

  it('asks for the page at a cursor', async () => {
    const { server, listening } = setup();
    server.json(200, { next: null, results: [] });
    await expect(listening.getHistory('cD0=')).resolves.toEqual({ items: [], nextCursor: null });
    expect(server.calls[0].url).toBe('https://api.test/api/analytics/history/?cursor=cD0%3D');
  });
});
