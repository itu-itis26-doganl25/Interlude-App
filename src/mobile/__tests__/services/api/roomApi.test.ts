import { createHttpClient } from '@/services/api/httpClient';
import { createApiRoomService } from '@/services/api/roomApi';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { makeSong } from '../../helpers/fixtures';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

const base = 'https://api.test/api/';
const page = (patch: object = {}) => ({
  id: 4,
  name: 'Friday',
  host: { id: 3, username: 'nova' },
  participant_count: 2,
  current_song: null,
  is_private: false,
  auto_approve: true,
  invite_token: null,
  created_at: '2026-12-16T12:00:00Z',
  ...patch,
});

function setup() {
  const server = createFakeFetch();
  const http = createHttpClient({
    baseUrl: 'https://api.test',
    tokens: createMemoryTokenStore({ access: 'a', refresh: 'r' }),
    fetch: server.fetch,
  });
  const people = { card: jest.fn(async () => ({ displayName: 'Nova Wave', avatarUrl: null })) };
  const getSongs = jest.fn(async (ids: string[]) => ids.map((id) => makeSong({ id })));
  const rooms = createApiRoomService(http, people, getSongs);
  const requests = () => server.calls.map((c) => `${c.method} ${c.url.replace(base, '')}`);
  return { server, rooms, requests };
}

describe('apiRoomService', () => {
  it('lists public rooms, busiest first', async () => {
    const { server, rooms } = setup();
    server.json(200, { results: [page(), page({ id: 5, participant_count: 7 })] });
    const list = await rooms.listRooms();
    expect(list.map((r) => r.id)).toEqual(['5', '4']);
    expect(list[0]).toMatchObject({ hostName: 'Nova Wave', visibility: 'public' });
  });

  it('creates a private room', async () => {
    const { server, rooms } = setup();
    server.json(201, page({ is_private: true, auto_approve: false }));
    const room = await rooms.createRoom({
      name: ' Friday ',
      visibility: 'private',
      autoApprove: false,
    });
    expect(server.calls[0].body).toEqual({
      name: 'Friday',
      is_private: true,
      auto_approve: false,
    });
    expect(room.visibility).toBe('private');
  });

  it('refuses a name that is too short without asking', async () => {
    const { server, rooms } = setup();
    await expect(
      rooms.createRoom({ name: 'ab', visibility: 'public', autoApprove: true }),
    ).rejects.toMatchObject({ code: 'invalid_name' });
    expect(server.calls).toHaveLength(0);
  });

  it.each([
    [200, page(), { status: 'joined' }],
    [202, { status: 'pending', request_id: 9 }, { status: 'pending', requestId: '9' }],
  ])('joins (%d)', async (status, body, expected) => {
    const { server, rooms } = setup();
    server.json(status, body);
    await expect(rooms.join('4', 'tok')).resolves.toEqual(expected);
    expect(server.calls[0].body).toEqual({ invite: 'tok' });
  });

  it.each([
    [404, 'room_private', 'room_private'],
    [404, 'not_found', 'room_not_found'],
    [403, 'room_banned', 'room_banned'],
    [409, 'room_full', 'room_full'],
  ])('turns %d %s into %s', async (status, code, expected) => {
    const { server, rooms } = setup();
    server.error(status, code);
    await expect(rooms.join('4')).rejects.toMatchObject({ code: expected });
  });

  it('gives older messages oldest first', async () => {
    const { server, rooms } = setup();
    const message = (id: number) => ({
      id,
      kind: 'chat',
      author: { id: 3, username: 'nova' },
      text: `m${id}`,
      song: null,
      request_status: null,
      created_at: '2026-12-16T12:00:00Z',
    });
    server.json(200, { results: [message(2), message(1)], next_before: null });
    const messages = await rooms.getMessages('4');
    expect(messages.map((m) => m.id)).toEqual(['1', '2']);
    expect(messages[0].author).toEqual({ id: '3', displayName: 'Nova Wave', avatarUrl: null });
  });

  it('builds the invite link from the token the host gets', async () => {
    const { server, rooms, requests } = setup();
    server.json(200, page({ is_private: true, invite_token: 'tok' }));
    await expect(rooms.getInviteLink('4')).resolves.toBe('interlude://room/4?invite=tok');
    expect(requests()).toEqual(['GET rooms/4/']);
  });

  it('rejects an id the server cannot have', async () => {
    const { server, rooms } = setup();
    await expect(rooms.join('r1')).rejects.toMatchObject({ code: 'room_not_found' });
    expect(server.calls).toHaveLength(0);
  });

  it('completes the songs of older requests', async () => {
    const { server, rooms } = setup();
    server.json(200, {
      results: [
        {
          id: 3,
          kind: 'request',
          author: { id: 3, username: 'nova' },
          text: '',
          song: { id: 12, title: 'y' },
          request_status: 'queued',
          created_at: '2026-12-16T12:00:00Z',
        },
      ],
      next_before: null,
    });
    const [message] = await rooms.getMessages('4');
    expect(message.song).toMatchObject({ id: '12', artistName: makeSong().artistName });
  });

  it('reads every page of rooms', async () => {
    const { server, rooms, requests } = setup();
    server.json(200, { next: 'x', results: [page()] });
    server.json(200, { next: null, results: [page({ id: 5 })] });
    await expect(rooms.listRooms()).resolves.toHaveLength(2);
    expect(requests()).toEqual(['GET rooms/?page=1', 'GET rooms/?page=2']);
  });
});
