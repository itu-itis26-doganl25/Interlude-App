import type { Album, Song, User } from '@/types/models';
import { getMockSessionUser, updateMockSessionUser } from './authService';
import { albums, artists, songs } from './musicService';

export interface ProfileLink {
  label: string;
  url: string;
}

export interface StudioSummary {
  totalPlays: number;
  last7Days: number[];
}

/** The server never reveals which private room someone is in. */
export type NowPlayingRoom =
  | { visibility: 'public'; id: string; name: string }
  | { visibility: 'private' };

export interface NowPlaying {
  song: Song;
  /** null when listening alone. */
  room: NowPlayingRoom | null;
}

export interface UserProfile {
  user: User;
  bio: string | null;
  links: ProfileLink[];
  followerCount: number;
  followingCount: number;
  totalPlays: number; // musician: song plays, listener: songs listened
  isFollowing: boolean; // does the logged-in user follow this profile?
  recentlyPlayed: Song[]; // backend derives this from ListeningEvent records
  followedArtists: User[];
  popularSongs: Song[];
  albums: Album[];
  studioSummary: StudioSummary | null; // only for the viewer's own musician profile
  /** Sent only to friends (mutual follows), and only while something is playing. */
  nowPlaying: NowPlaying | null;
}

/** Someone the logged-in user follows and is followed by. */
export interface Friend {
  user: User;
  /** null when nothing is playing or the friend does not share it; the app cannot tell which. */
  nowPlaying: NowPlaying | null;
}

/** What others may see. Your own history and statistics are not affected. */
export interface PrivacySettings {
  showListeningNow: boolean;
  showRecentlyPlayed: boolean;
}

export interface ProfileUpdate {
  displayName: string;
  bio: string | null;
  links: ProfileLink[];
  /** Left out: the photo stays. null removes it. Otherwise a local file to upload. */
  avatar?: { uri: string; mimeType: string } | null;
}

export type ConnectionKind = 'followers' | 'following';

/** Contract the real REST implementation (WBS-14.3) must satisfy. */
export interface UserService {
  getProfile(userId: string): Promise<UserProfile>;
  getConnections(userId: string, kind: ConnectionKind): Promise<User[]>;
  searchUsers(query: string): Promise<User[]>;
  setFollowing(userId: string, follow: boolean): Promise<void>;
  /** In any order; the app sorts them. */
  getFriends(): Promise<Friend[]>;
  getPrivacySettings(): Promise<PrivacySettings>;
  /** Changes only the given settings and returns all of them. The server enforces them. */
  updatePrivacySettings(patch: Partial<PrivacySettings>): Promise<PrivacySettings>;
  /**
   * Returns the updated logged-in user. The server must check the same rules as the app,
   * above all that links are only http or https.
   */
  updateMyProfile(update: ProfileUpdate): Promise<User>;
}

// ---------- Mock implementation ----------

const delay = (ms = 500) => new Promise<void>((r) => setTimeout(r, ms));
const now = new Date().toISOString();

const listeners: User[] = [
  { id: 'u7', email: 'caner@interlude.app', displayName: 'caner', avatarUrl: null, role: 'listener', createdAt: now },
  { id: 'u9', email: 'melis@interlude.app', displayName: 'melis', avatarUrl: null, role: 'listener', createdAt: now },
  { id: 'u11', email: 'deniz@interlude.app', displayName: 'deniz', avatarUrl: null, role: 'listener', createdAt: now },
];

const following = new Set<string>(['a1']); // ids the logged-in user follows

/** Mock only: who follows the logged-in user back. Together with `following` this makes friends. */
const followers = new Set<string>(['a1', 'u7', 'u9', 'u11']);

// a1 is a friend from the start; follow melis (u9), caner (u7) or deniz (u11, no activity)
// to see the other cases.
const activity: Record<string, NowPlaying> = {
  a1: { song: songs[1], room: { visibility: 'public', id: 'r2', name: 'Indie Friday' } },
  u9: { song: songs[3], room: { visibility: 'private' } },
  u7: { song: songs[2], room: null },
};

// Mock only: nobody else looks at this app, so the effect of these cannot be seen.
let privacy: PrivacySettings = { showListeningNow: true, showRecentlyPlayed: true };

/** Mock only: saved bios and links, by email because every mock login has the same id. */
const profileEdits = new Map<string, { bio: string | null; links: ProfileLink[] }>();

function findUser(id: string): User | null {
  const me = getMockSessionUser();
  return (
    artists.find((a) => a.id === id) ??
    listeners.find((l) => l.id === id) ??
    (me?.id === id ? me : null)
  );
}

export const mockUserService: UserService = {
  async getProfile(userId) {
    await delay();
    const user = findUser(userId);
    if (!user) throw new Error('User not found');

    const isMusician = user.role === 'musician';
    const isSelf = getMockSessionUser()?.id === userId;
    // Mock only: the logged-in musician has no catalogue, so borrow a1's.
    const contentOwner = artists.some((a) => a.id === userId) ? userId : 'a1';

    const edit = isSelf ? profileEdits.get(user.email) : undefined;
    const defaultBio = isMusician
      ? 'Producer and songwriter from Istanbul. Making late-night electronic music.'
      : null;
    const defaultLinks = isMusician
      ? [
          { label: 'Instagram', url: 'https://instagram.com' },
          { label: 'Website', url: 'https://example.com' },
        ]
      : [];

    return {
      user,
      bio: edit ? edit.bio : defaultBio,
      links: edit ? edit.links : defaultLinks,
      followerCount: (isMusician ? 1280 : 42) + (following.has(userId) ? 1 : 0),
      followingCount: 18,
      totalPlays: isMusician ? 2_540_000 : 3_410,
      isFollowing: following.has(userId),
      recentlyPlayed: isMusician ? [] : songs.slice(0, 4),
      followedArtists: isMusician ? [] : artists,
      popularSongs: isMusician
        ? songs.filter((s) => s.artistId === contentOwner).sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0))
        : [],
      albums: isMusician ? albums.filter((a) => a.artistId === contentOwner) : [],
      studioSummary:
        isSelf && isMusician
          ? { totalPlays: 2_540_000, last7Days: [320, 410, 380, 520, 610, 580, 790] }
          : null,
      nowPlaying:
        following.has(userId) && followers.has(userId) ? (activity[userId] ?? null) : null,
    };
  },

  async getConnections(userId, kind) {
    await delay(400);
    const all = [...artists, ...listeners].filter((u) => u.id !== userId);
    return kind === 'followers' ? all.slice(0, 4) : all.slice(1, 5);
  },

  async searchUsers(query) {
    await delay(300);
    const q = query.trim().toLowerCase();
    const myId = getMockSessionUser()?.id;
    return [...artists, ...listeners].filter(
      (u) => u.id !== myId && u.displayName.toLowerCase().includes(q),
    );
  },

  async getFriends() {
    await delay(400);
    return [...artists, ...listeners]
      .filter((u) => following.has(u.id) && followers.has(u.id))
      .map((user) => ({ user, nowPlaying: activity[user.id] ?? null }));
  },

  async getPrivacySettings() {
    await delay(300);
    return { ...privacy };
  },

  async updatePrivacySettings(patch) {
    await delay(300);
    privacy = { ...privacy, ...patch };
    return { ...privacy };
  },

  async updateMyProfile({ displayName, bio, links, avatar }) {
    await delay(600);
    const user = updateMockSessionUser({
      displayName,
      // Mock only: there is no server to upload to, so the local file is shown.
      ...(avatar === undefined ? {} : { avatarUrl: avatar?.uri ?? null }),
    });
    if (!user) throw new Error('Not logged in');
    profileEdits.set(user.email, { bio, links: links.map((link) => ({ ...link })) });
    return user;
  },

  async setFollowing(userId, follow) {
    await delay(200);
    if (follow) following.add(userId);
    else following.delete(userId);
  },
};