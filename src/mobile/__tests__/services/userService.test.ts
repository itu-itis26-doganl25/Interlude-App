import { mockAuthService } from '@/services/authService';
import { mockUserService } from '@/services/userService';
import { settle } from '../helpers/timers';

beforeEach(async () => {
  jest.useFakeTimers();
  await settle(mockAuthService.logout());
});
afterEach(() => jest.useRealTimers());

const login = (email: string) => settle(mockAuthService.login({ email, password: 'password123' }));

describe('getProfile', () => {
  it('returns a musician profile with catalogue, bio and links', async () => {
    const p = await settle(mockUserService.getProfile('a1'));
    expect(p.user.role).toBe('musician');
    expect(p.bio).toBeTruthy();
    expect(p.links.length).toBeGreaterThan(0);
    expect(p.popularSongs.length).toBeGreaterThan(0);
    expect(p.albums.length).toBeGreaterThan(0);
    expect(p.recentlyPlayed).toEqual([]);
    expect(p.followedArtists).toEqual([]);
  });

  it('sorts popular songs by play count', async () => {
    const { popularSongs } = await settle(mockUserService.getProfile('a2'));
    const counts = popularSongs.map((s) => s.playCount ?? 0);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });

  it('returns a listener profile with recent songs and followed artists', async () => {
    const p = await settle(mockUserService.getProfile('u7'));
    expect(p.user.role).toBe('listener');
    expect(p.recentlyPlayed.length).toBeGreaterThan(0);
    expect(p.followedArtists.length).toBeGreaterThan(0);
    expect(p.popularSongs).toEqual([]);
    expect(p.studioSummary).toBeNull();
  });

  it('hides the studio summary on other musicians’ profiles', async () => {
    await login('musician@test.com');
    const p = await settle(mockUserService.getProfile('a1'));
    expect(p.studioSummary).toBeNull();
  });

  it('includes the studio summary on the logged-in musician’s own profile', async () => {
    const session = await login('musician@test.com');
    const p = await settle(mockUserService.getProfile(session.user.id));
    expect(p.user.role).toBe('musician');
    expect(p.studioSummary?.last7Days).toHaveLength(7);
  });

  it('resolves the logged-in listener’s own profile without a studio summary', async () => {
    const session = await login('taha@test.com');
    const p = await settle(mockUserService.getProfile(session.user.id));
    expect(p.user.displayName).toBe('taha');
    expect(p.studioSummary).toBeNull();
  });

  it('rejects for an unknown user', async () => {
    await expect(settle(mockUserService.getProfile('nope'))).rejects.toThrow('User not found');
  });
});

describe('setFollowing', () => {
  it('toggles the follow state for a user', async () => {
    expect((await settle(mockUserService.getProfile('a2'))).isFollowing).toBe(false);
    await settle(mockUserService.setFollowing('a2', true));
    expect((await settle(mockUserService.getProfile('a2'))).isFollowing).toBe(true);
    await settle(mockUserService.setFollowing('a2', false));
    expect((await settle(mockUserService.getProfile('a2'))).isFollowing).toBe(false);
  });
});

describe('getConnections', () => {
  it('never includes the profile owner', async () => {
    const list = await settle(mockUserService.getConnections('a1', 'followers'));
    expect(list.map((u) => u.id)).not.toContain('a1');
  });

  it('returns different lists for followers and following', async () => {
    const followers = await settle(mockUserService.getConnections('u7', 'followers'));
    const following = await settle(mockUserService.getConnections('u7', 'following'));
    expect(followers.map((u) => u.id)).not.toEqual(following.map((u) => u.id));
  });
});

describe('getFriends', () => {
  const friends = () => settle(mockUserService.getFriends());
  const friendIds = async () => (await friends()).map((f) => f.user.id);
  const follow = (id: string, value = true) => settle(mockUserService.setFollowing(id, value));

  it('returns only people who follow each other', async () => {
    expect(await friendIds()).toEqual(['a1']);
    await follow('a2'); // does not follow back
    expect(await friendIds()).toEqual(['a1']);
    await follow('a2', false);
  });

  it('follows changes in who the user follows', async () => {
    await follow('u7');
    expect(await friendIds()).toContain('u7');
    await follow('a1', false);
    expect(await friendIds()).not.toContain('a1');
    await follow('u7', false);
    await follow('a1');
  });

  it('tells what each friend is playing without revealing private rooms', async () => {
    for (const id of ['u7', 'u9', 'u11']) await follow(id);
    const byId = new Map((await friends()).map((f) => [f.user.id, f.nowPlaying]));
    expect(byId.get('a1')?.room).toEqual({ visibility: 'public', id: 'r2', name: 'Indie Friday' });
    expect(byId.get('u9')?.room).toEqual({ visibility: 'private' });
    expect(byId.get('u7')?.room).toBeNull();
    expect(byId.has('u11')).toBe(true);
    expect(byId.get('u11')).toBeNull();
    for (const id of ['u7', 'u9', 'u11']) await follow(id, false);
  });
});

describe('privacy settings', () => {
  const read = () => settle(mockUserService.getPrivacySettings());

  it('shows everything by default', async () => {
    expect(await read()).toEqual({ showListeningNow: true, showRecentlyPlayed: true });
  });

  it('changes only what is sent and remembers it', async () => {
    const updated = await settle(
      mockUserService.updatePrivacySettings({ showListeningNow: false }),
    );
    expect(updated).toEqual({ showListeningNow: false, showRecentlyPlayed: true });
    expect(await read()).toEqual(updated);
    await settle(mockUserService.updatePrivacySettings({ showListeningNow: true }));
  });

  it('does not let callers change the stored settings from outside', async () => {
    const settings = await read();
    settings.showRecentlyPlayed = false;
    expect((await read()).showRecentlyPlayed).toBe(true);
  });
});

describe('updateMyProfile', () => {
  const links = [{ label: 'Site', url: 'https://nova.example' }];
  const update = (o: Record<string, unknown> = {}) =>
    settle(
      mockUserService.updateMyProfile({
        displayName: 'New Name',
        bio: 'New bio.',
        links,
        ...o,
      }),
    );

  it('rejects when nobody is logged in', async () => {
    await expect(update()).rejects.toThrow();
  });

  it('changes the name, bio and links', async () => {
    const { user } = await login('edit-musician@test.com');
    const saved = await update();
    expect(saved).toMatchObject({ id: user.id, displayName: 'New Name', avatarUrl: null });

    const profile = await settle(mockUserService.getProfile(user.id));
    expect(profile.user.displayName).toBe('New Name');
    expect(profile.bio).toBe('New bio.');
    expect(profile.links).toEqual(links);
  });

  it('keeps a cleared bio and link list empty', async () => {
    const { user } = await login('cleared-musician@test.com');
    await update({ bio: null, links: [] });
    const profile = await settle(mockUserService.getProfile(user.id));
    expect(profile.bio).toBeNull();
    expect(profile.links).toEqual([]);
  });

  it('sets, keeps and removes the photo', async () => {
    await login('photo@test.com');
    const withPhoto = await update({
      avatar: { uri: 'file:///me.jpg', mimeType: 'image/jpeg' },
    });
    expect(withPhoto.avatarUrl).toBe('file:///me.jpg');
    expect((await update({ displayName: 'Other' })).avatarUrl).toBe('file:///me.jpg');
    expect((await update({ avatar: null })).avatarUrl).toBeNull();
  });
});

describe('searchUsers', () => {
  it('matches display names case-insensitively', async () => {
    const r = await settle(mockUserService.searchUsers('CAN'));
    expect(r.map((u) => u.displayName)).toContain('caner');
  });

  it('returns nothing for unknown names', async () => {
    expect(await settle(mockUserService.searchUsers('zzzz'))).toEqual([]);
  });
});