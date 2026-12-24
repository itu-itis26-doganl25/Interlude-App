import { createHttpClient } from '@/services/api/httpClient';
import { createApiUserService } from '@/services/api/userApi';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

const base = 'https://api.test/api/';
const person = (id: number, role = 'listener') => ({
  id,
  username: `user_${id}`,
  display_name: `Person ${id}`,
  avatar_url: null,
  role,
});
const card = {
  id: 11,
  title: 'Song',
  artist: person(3, 'musician'),
  album: { id: 5, title: 'Album' },
  cover: null,
  duration_seconds: 60,
};
const profile = {
  user: person(3, 'musician'),
  bio: '',
  links: [],
  follower_count: 2,
  following_count: 1,
  is_following: true,
  now_playing: { song: card, room: { visibility: 'public', id: 4, name: 'Friday' } },
  popular_songs: [{ ...card, play_count: 7 }],
  albums: [{ id: 5 }],
};
const me = {
  id: 7,
  username: 'me',
  email: 'me@test.dev',
  role: 'listener',
  display_name: 'New Name',
  avatar_url: null,
  created_at: '2026-12-01T00:00:00Z',
};

function setup() {
  const server = createFakeFetch();
  const http = createHttpClient({
    baseUrl: 'https://api.test',
    tokens: createMemoryTokenStore({ access: 'a', refresh: 'r' }),
    fetch: server.fetch,
  });
  const readFile = jest.fn(() => new Blob(['x']));
  const onProfileSaved = jest.fn();
  const users = createApiUserService({ http, readFile, onProfileSaved });
  const requests = () => server.calls.map((c) => `${c.method} ${c.url.replace(base, '')}`);
  return { server, users, requests, readFile, onProfileSaved };
}

describe('getProfile', () => {
  it('maps a musician with their albums and public playlists', async () => {
    const { server, users } = setup();
    server
      .json(200, profile)
      .json(200, {
        results: [
          {
            id: 9,
            name: 'Mix',
            owner: { id: 3, username: 'user_3' },
            cover_url: null,
            item_count: 4,
            created_at: '2026-12-01T00:00:00Z',
          },
        ],
      })
      .json(200, {
        results: [
          {
            id: 5,
            title: 'Album',
            artist: { id: 3, username: 'user_3' },
            cover: null,
            release_date: null,
            song_count: 8,
          },
        ],
      });

    const result = await users.getProfile('3');

    expect(result).toMatchObject({
      user: { id: '3', displayName: 'Person 3', role: 'musician' },
      bio: null,
      followerCount: 2,
      isFollowing: true,
      studioSummary: null,
      recentlyPlayed: [],
    });
    expect(result.popularSongs[0]).toMatchObject({ playCount: 7, albumId: '5' });
    expect(result.albums[0]).toMatchObject({ trackCount: 8, artistName: 'Person 3' });
    expect(result.playlists[0]).toMatchObject({ id: '9', songCount: 4, ownerName: 'Person 3' });
    expect(result.nowPlaying?.room).toEqual({ visibility: 'public', id: '4', name: 'Friday' });
  });

  it('rejects an id the server cannot have', async () => {
    const { server, users } = setup();
    await expect(users.getProfile('u7')).rejects.toMatchObject({ status: 404 });
    expect(server.calls).toHaveLength(0);
  });
});

describe('people', () => {
  it('reads every page of the friends', async () => {
    const { server, users, requests } = setup();
    server
      .json(200, { next: 'x', results: [{ ...person(1), now_playing: null }] })
      .json(200, { next: null, results: [{ ...person(2), now_playing: { song: card, room: null } }] });

    const friends = await users.getFriends();

    expect(friends.map((f) => f.user.id)).toEqual(['1', '2']);
    expect(friends[1].nowPlaying?.room).toBeNull();
    expect(requests()[1]).toBe('GET me/friends/?page=2&page_size=100');
  });

  it('lists connections, searches and follows', async () => {
    const { server, users, requests } = setup();
    server
      .json(200, { next: null, results: [person(1)] })
      .json(200, { results: [person(2)] })
      .json(200, {})
      .json(200, {});

    await users.getConnections('3', 'followers');
    await users.searchUsers(' ada ');
    await users.setFollowing('3', true);
    await users.setFollowing('3', false);

    expect(requests()).toEqual([
      'GET profiles/3/followers/?page=1&page_size=100',
      'GET search/?q=ada&type=person&page_size=20',
      'POST profiles/3/follow/',
      'DELETE profiles/3/follow/',
    ]);
  });
});

describe('own settings', () => {
  it('reads and changes the privacy setting', async () => {
    const { server, users } = setup();
    server.json(200, { show_listening_now: true }).json(200, { show_listening_now: false });

    await expect(users.getPrivacySettings()).resolves.toEqual({ showListeningNow: true });
    await expect(users.updatePrivacySettings({ showListeningNow: false })).resolves.toEqual({
      showListeningNow: false,
    });
    expect(server.calls[1].body).toEqual({ show_listening_now: false });
  });

  it('saves a profile and tells who keeps the user', async () => {
    const { server, users, onProfileSaved } = setup();
    server.json(200, me);

    const user = await users.updateMyProfile({
      displayName: 'New Name',
      bio: null,
      links: [],
      avatar: null,
    });

    expect(server.calls[0].body).toEqual({
      display_name: 'New Name',
      bio: '',
      links: [],
      remove_avatar: true,
    });
    expect(user.displayName).toBe('New Name');
    expect(onProfileSaved).toHaveBeenCalledWith(user);
  });

  it('uploads a new photo as a file', async () => {
    const { server, users, readFile } = setup();
    server.json(200, me);

    await users.updateMyProfile({
      displayName: 'New Name',
      bio: 'hi',
      links: [],
      avatar: { uri: 'file:///photo.jpg', mimeType: 'image/jpeg' },
    });

    expect(readFile).toHaveBeenCalledWith('file:///photo.jpg');
    expect(server.calls[0].method).toBe('PATCH');
  });
});
