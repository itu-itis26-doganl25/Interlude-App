import { toAlbum, toArtist, toRoom, toSong } from '@/services/api/catalogAdapters';

const artist = { id: 3, username: 'nova_01' };
const names = new Map([[3, 'Nova Wave']]);
const song = {
  id: 11,
  title: 'Midnight Static',
  artist,
  album: 5,
  cover: 'https://cdn.test/song.jpg',
  duration_seconds: 214,
};
const album = {
  id: 5,
  title: 'Static Dreams',
  artist,
  cover: 'https://cdn.test/album.jpg',
  release_date: '2026-10-20',
  song_count: 2,
};
const room = {
  id: 9,
  name: 'Late Night',
  host: artist,
  participant_count: 4,
  current_song: { id: 11, title: 'Midnight Static' },
};

describe('toSong', () => {
  it('maps the server song, without a play count', () => {
    expect(toSong(song, names)).toEqual({
      id: '11',
      title: 'Midnight Static',
      artistId: '3',
      artistName: 'Nova Wave',
      albumId: '5',
      coverUrl: 'https://cdn.test/song.jpg',
      durationMs: 214000,
      audioUrl: '',
    });
  });

  it('falls back to the username, the album cover and a zero length', () => {
    const bare = { ...song, album: null, cover: null, duration_seconds: null };
    expect(toSong(bare, new Map(), 'https://cdn.test/fallback.jpg')).toMatchObject({
      artistName: 'nova_01',
      albumId: null,
      coverUrl: 'https://cdn.test/fallback.jpg',
      durationMs: 0,
    });
  });
});

describe('toAlbum', () => {
  it('maps an album from a list, which has no song ids', () => {
    expect(toAlbum(album, names)).toEqual({
      id: '5',
      title: 'Static Dreams',
      artistId: '3',
      artistName: 'Nova Wave',
      coverUrl: 'https://cdn.test/album.jpg',
      releaseDate: '2026-10-20',
      trackCount: 2,
      songIds: [],
    });
  });

  it('keeps a missing release date as null', () => {
    expect(toAlbum({ ...album, release_date: null }, names).releaseDate).toBeNull();
  });
});

describe('toRoom', () => {
  it('maps a listed room; only the title of its song is known', () => {
    expect(
      toRoom({ ...room, auto_approve: false, created_at: '2026-12-16T10:00:00Z' }, names),
    ).toEqual({
      id: '9',
      name: 'Late Night',
      hostId: '3',
      hostName: 'Nova Wave',
      visibility: 'public',
      autoApprove: false,
      listenerCount: 4,
      createdAt: '2026-12-16T10:00:00Z',
      currentSong: {
        id: '11',
        title: 'Midnight Static',
        artistId: '',
        artistName: '',
        albumId: null,
        coverUrl: null,
        durationMs: 0,
        audioUrl: '',
      },
    });
  });

  it('maps a search result, which has no access settings', () => {
    expect(toRoom({ ...room, current_song: null }, names)).toMatchObject({
      autoApprove: true,
      createdAt: '',
      currentSong: null,
    });
  });
});

describe('toArtist', () => {
  it('maps a search result to a user without e-mail', () => {
    expect(
      toArtist({ id: 3, username: 'nova_01', display_name: '', avatar_url: null }),
    ).toEqual({
      id: '3',
      email: '',
      displayName: 'nova_01',
      avatarUrl: null,
      role: 'musician',
      createdAt: '',
    });
  });
});
