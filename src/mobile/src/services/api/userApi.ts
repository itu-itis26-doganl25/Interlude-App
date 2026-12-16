/** Profiles, follows, friends, privacy and finding people. */
import type { Album, Song, User } from '@/types/models';
import type { NowPlaying, StudioSummary, UserService } from '../userService';
import { isServerId, toId, toUser, type UserDto } from './adapters';
import { toAlbum, type AlbumDto, type ArtistDto } from './catalogAdapters';
import { ApiError } from './errors';
import type { HttpClient } from './httpClient';
import { toPlaylist, type PlaylistDto } from './libraryApi';

const PAGE_SIZE = 100;
const SEARCH_LIMIT = 20;
const MAX_QUERY = 100;

interface PersonDto extends ArtistDto {
  role: string;
}

/** A song as profiles send it: the artist comes with their display name. */
interface SongCardDto {
  id: number;
  title: string;
  artist: PersonDto;
  album: { id: number; title: string } | null;
  cover: string | null;
  duration_seconds: number | null;
  play_count?: number;
}

interface NowPlayingDto {
  song: SongCardDto;
  room: { visibility: 'public'; id: number; name: string } | { visibility: 'private' } | null;
}

interface ProfileDto {
  user: PersonDto;
  bio: string;
  links: { label: string; url: string }[];
  follower_count: number;
  following_count: number;
  is_following: boolean;
  now_playing: NowPlayingDto | null;
  popular_songs?: SongCardDto[];
  albums?: { id: number }[];
  recently_played?: SongCardDto[];
  followed_artists?: PersonDto[];
}

const nameOf = (person: ArtistDto) => person.display_name || person.username;

const toPerson = (dto: PersonDto): User => ({
  id: toId(dto.id),
  email: '',
  displayName: nameOf(dto),
  avatarUrl: dto.avatar_url,
  role: dto.role === 'musician' ? 'musician' : 'listener',
  createdAt: '',
});

const toCardSong = (dto: SongCardDto): Song => ({
  id: toId(dto.id),
  title: dto.title,
  artistId: toId(dto.artist.id),
  artistName: nameOf(dto.artist),
  albumId: dto.album ? toId(dto.album.id) : null,
  coverUrl: dto.cover,
  durationMs: (dto.duration_seconds ?? 0) * 1000,
  audioUrl: '',
  ...(dto.play_count !== undefined && { playCount: dto.play_count }),
});

const toNowPlaying = (dto: NowPlayingDto | null): NowPlaying | null =>
  dto && {
    song: toCardSong(dto.song),
    room:
      dto.room?.visibility === 'public'
        ? { visibility: 'public', id: toId(dto.room.id), name: dto.room.name }
        : dto.room,
  };

export function createApiUserService({
  http,
  readFile,
  onProfileSaved = () => {},
  studioSummary = async () => null,
}: {
  http: HttpClient;
  /** Turns a local file address into what can be uploaded. */
  readFile: (uri: string) => Blob;
  /** For whoever keeps a copy of the signed-in user. */
  onProfileSaved?: (user: User) => void;
  /** The studio card of a musician's own profile; null for anyone else. */
  studioSummary?: (userId: string) => Promise<StudioSummary | null>;
}): UserService {
  const allPages = async <T>(path: string): Promise<T[]> => {
    const all: T[] = [];
    for (let page = 1; ; page++) {
      const body = await http.request<{ next: string | null; results: T[] }>(path, {
        query: { page, page_size: PAGE_SIZE },
      });
      all.push(...body.results);
      if (!body.next) return all;
    }
  };

  /** Profiles only send album covers and titles, so the catalogue is asked for the rest. */
  const albumsOf = async (user: PersonDto, listed: { id: number }[]): Promise<Album[]> => {
    if (listed.length === 0) return [];
    const { results } = await http.request<{ results: AlbumDto[] }>('catalogue/albums/', {
      query: { artist: user.id, page_size: PAGE_SIZE },
    });
    const names = new Map([[user.id, nameOf(user)]]);
    return listed.flatMap(({ id }) => {
      const found = results.find((album) => album.id === id);
      return found ? [toAlbum(found, names)] : [];
    });
  };

  return {
    async getProfile(userId) {
      if (!isServerId(userId)) throw new ApiError(404, 'not_found', 'User not found.');
      const [profile, playlists] = await Promise.all([
        http.request<ProfileDto>(`profiles/${userId}/`),
        http.request<{ results: PlaylistDto[] }>(`playlists/users/${userId}/`, {
          query: { page_size: PAGE_SIZE },
        }),
      ]);
      const names = new Map([[profile.user.id, nameOf(profile.user)]]);
      return {
        user: toPerson(profile.user),
        bio: profile.bio || null,
        links: profile.links,
        followerCount: profile.follower_count,
        followingCount: profile.following_count,
        isFollowing: profile.is_following,
        recentlyPlayed: (profile.recently_played ?? []).map(toCardSong),
        followedArtists: (profile.followed_artists ?? []).map(toPerson),
        popularSongs: (profile.popular_songs ?? []).map(toCardSong),
        albums: await albumsOf(profile.user, profile.albums ?? []),
        playlists: playlists.results.map((playlist) => toPlaylist(playlist, names, [])),
        studioSummary:
          profile.user.role === 'musician' ? await studioSummary(toId(profile.user.id)) : null,
        nowPlaying: toNowPlaying(profile.now_playing),
      };
    },

    async getConnections(userId, kind) {
      return (await allPages<PersonDto>(`profiles/${userId}/${kind}/`)).map(toPerson);
    },

    async searchUsers(query) {
      const found = await http.request<{ results: PersonDto[] }>('search/', {
        query: { q: query.trim().slice(0, MAX_QUERY), type: 'person', page_size: SEARCH_LIMIT },
      });
      return found.results.map(toPerson);
    },

    async setFollowing(userId, follow) {
      await http.request(`profiles/${userId}/follow/`, { method: follow ? 'POST' : 'DELETE' });
    },

    async getFriends() {
      const rows = await allPages<PersonDto & { now_playing: NowPlayingDto | null }>('me/friends/');
      return rows.map((row) => ({ user: toPerson(row), nowPlaying: toNowPlaying(row.now_playing) }));
    },

    async getPrivacySettings() {
      const dto = await http.request<{ show_listening_now: boolean }>('me/privacy/');
      return { showListeningNow: dto.show_listening_now };
    },

    async updatePrivacySettings({ showListeningNow }) {
      const dto = await http.request<{ show_listening_now: boolean }>('me/privacy/', {
        method: 'PATCH',
        body: { show_listening_now: showListeningNow },
      });
      return { showListeningNow: dto.show_listening_now };
    },

    async updateMyProfile({ displayName, bio, links, avatar }) {
      const fields = { display_name: displayName, bio: bio ?? '', links };
      let body: unknown = fields;
      if (avatar === null) body = { ...fields, remove_avatar: true };
      if (avatar) {
        const form = new FormData();
        form.append('display_name', fields.display_name);
        form.append('bio', fields.bio);
        form.append('links', JSON.stringify(links));
        form.append('avatar', readFile(avatar.uri));
        body = form;
      }
      const user = toUser(await http.request<UserDto>('profiles/me/', { method: 'PATCH', body }));
      onProfileSaved(user);
      return user;
    },
  };
}
