// Owner: C (Sudenaz). Profile pages for listeners and musicians (WBS-4.2, FR-12, FR-13).

import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { PublicPlaylists } from '../playlists/PublicPlaylists';
import { getMyProfile, getProfile, isMusicianProfile } from './api';
import type { AlbumCard, ListenerProfile, MusicianProfile, PopularSong, Profile, SongCard } from './api';
import { Avatar } from './Avatar';
import { FollowButton } from './FollowButton';
import { PersonRow } from './PersonRow';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; profile: Profile }
  | { status: 'not-found' }
  | { status: 'error' };

const ROLE_LABELS = { listener: 'LISTENER', musician: 'MUSICIAN', admin: 'ADMIN' } as const;

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function formatDuration(seconds: number | null): string {
  if (seconds === null) return '';
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** /profile shows the signed-in user; /users/:userId and /musicians/:musicianId show anyone. */
export function ProfilePage() {
  const { userId, musicianId } = useParams();
  const location = useLocation();
  const saved = Boolean((location.state as { saved?: boolean } | null)?.saved);
  const id = userId ?? musicianId;
  // A new key starts a fresh ProfileView when the URL moves to another person.
  return <ProfileView key={id ?? 'me'} id={id} saved={saved} />;
}

function ProfileView({ id, saved }: { id: string | undefined; saved: boolean }) {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    const request = id === undefined ? getMyProfile() : getProfile(id);
    request
      .then((profile) => {
        if (!cancelled) setState(profile ? { status: 'ready', profile } : { status: 'not-found' });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (state.status === 'loading') {
    return <p className="profile-status" role="status">Loading profile…</p>;
  }
  if (state.status === 'error') {
    return <p className="profile-status" role="alert">The profile could not be loaded. Please try again.</p>;
  }
  if (state.status === 'not-found') {
    return (
      <section className="page-container">
        <h1 className="page-heading">Profile not found</h1>
        <p className="page-lede">This account does not exist or is no longer active.</p>
        <Link className="text-link" to={paths.home}>Back to home</Link>
      </section>
    );
  }

  return <LoadedProfile profile={state.profile} saved={saved} />;
}

function LoadedProfile({ profile, saved }: { profile: Profile; saved: boolean }) {
  // Kept here so the counts follow the follow buttons without reloading the profile (WBS-4.4).
  const [followers, setFollowers] = useState(profile.follower_count);
  const [following, setFollowing] = useState(profile.following_count);

  return (
    <section className="page-container profile" aria-labelledby="profile-name">
      {saved && profile.is_me && (
        <p className="auth-banner auth-banner-success" role="status">Your profile was saved.</p>
      )}
      <ProfileHeader profile={profile} followers={followers} following={following}
        onFollowChange={(isFollowing, count) =>
          setFollowers((current) => count ?? current + (isFollowing ? 1 : -1))} />
      {isMusicianProfile(profile)
        ? <MusicianSections profile={profile} />
        : (
          <ListenerSections profile={profile}
            onArtistFollowChange={(isFollowing, count) => {
              // The server's count belongs to the artist; only my own "following" moves here.
              if (count === undefined) setFollowing((current) => current + (isFollowing ? 1 : -1));
            }} />
        )}
      <PublicPlaylists userId={profile.user.id} />
    </section>
  );
}

type FollowChange = (following: boolean, followerCount?: number) => void;

function ProfileHeader({ profile, followers, following, onFollowChange }: {
  profile: Profile;
  followers: number;
  following: number;
  onFollowChange: FollowChange;
}) {
  const { user } = profile;
  const isMusician = user.role === 'musician';
  const followersPath = profile.is_me ? paths.followers : links.userFollowers(String(user.id));
  const followingPath = profile.is_me ? paths.following : links.userFollowing(String(user.id));
  return (
    <header className="profile-header">
      <Avatar person={user} size="large" />
      <div className="profile-header-text">
        <div className="page-eyebrow"><span className="eyebrow-line" />{ROLE_LABELS[user.role]}</div>
        <h1 id="profile-name" className="profile-name">{user.display_name || user.username}</h1>
        <p className="profile-username">@{user.username}</p>
        <p className="profile-counts">
          <Link to={followersPath}>{plural(followers, 'follower')}</Link>
          <Link to={followingPath}>{`${following} following`}</Link>
        </p>
        {profile.bio && <p className="profile-bio">{profile.bio}</p>}
        {profile.links.length > 0 && (
          <ul className="profile-links">
            {profile.links.map((link) => (
              <li key={link.url}>
                <a href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a>
              </li>
            ))}
          </ul>
        )}
        <div className="profile-actions">
          {profile.is_me && (
            <Link to={paths.editProfile} className="button button-primary">Edit profile</Link>
          )}
          {!profile.is_me && (
            <FollowButton userId={user.id} name={user.display_name || user.username}
              following={profile.is_following} onChange={onFollowChange} />
          )}
          {isMusician && !profile.is_me && (
            <Link to={links.reportMusician(String(user.id))} className="text-link">
              Report a copyright concern
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

function ListenerSections({ profile, onArtistFollowChange }: {
  profile: ListenerProfile;
  onArtistFollowChange: FollowChange;
}) {
  return (
    <>
      <section className="profile-section" aria-labelledby="recent-title">
        <h2 id="recent-title">Recently played</h2>
        {profile.recently_played.length > 0
          ? <SongList songs={profile.recently_played} subtitle="artist" />
          : <p className="profile-empty">Nothing played yet.</p>}
      </section>
      {profile.followed_artists.length > 0 && (
        <section className="profile-section" aria-labelledby="artists-title">
          <h2 id="artists-title">Followed artists</h2>
          <ul className="person-list">
            {profile.followed_artists.map((artist) => (
              // Buttons only on my own page: elsewhere one of these artists could be me.
              <PersonRow key={artist.id} person={artist} action={profile.is_me && (
                <FollowButton userId={artist.id} name={artist.display_name || artist.username}
                  following={artist.is_following} onChange={onArtistFollowChange} />
              )} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function MusicianSections({ profile }: { profile: MusicianProfile }) {
  if (profile.popular_songs.length === 0 && profile.albums.length === 0) {
    return (
      <section className="profile-section">
        <p className="profile-empty">No releases yet.</p>
      </section>
    );
  }
  return (
    <>
      {profile.popular_songs.length > 0 && (
        <section className="profile-section" aria-labelledby="popular-title">
          <h2 id="popular-title">Popular songs</h2>
          <SongList songs={profile.popular_songs} subtitle="album" />
        </section>
      )}
      {profile.albums.length > 0 && (
        <section className="profile-section" aria-labelledby="albums-title">
          <h2 id="albums-title">Albums</h2>
          <AlbumGrid albums={profile.albums} />
        </section>
      )}
    </>
  );
}

function SongList({ songs, subtitle }: { songs: (SongCard | PopularSong)[]; subtitle: 'artist' | 'album' }) {
  return (
    <ol className="profile-songs">
      {songs.map((song, index) => (
        <li key={song.id} className="profile-song">
          <span className="profile-song-index">{index + 1}</span>
          {song.cover
            ? <img className="profile-song-cover" src={song.cover} alt="" />
            : <span className="profile-song-cover" aria-hidden="true" />}
          <span className="profile-song-title">
            <Link to={links.track(String(song.id))}>{song.title}</Link>
            <small>
              {subtitle === 'artist'
                ? song.artist.display_name || song.artist.username
                : song.album?.title ?? 'Single'}
            </small>
          </span>
          {'play_count' in song && <span className="profile-song-plays">{plural(song.play_count, 'play')}</span>}
          <span className="profile-song-duration">{formatDuration(song.duration_seconds)}</span>
        </li>
      ))}
    </ol>
  );
}

function AlbumGrid({ albums }: { albums: AlbumCard[] }) {
  return (
    <ul className="profile-albums">
      {albums.map((album) => (
        <li key={album.id}>
          <Link to={links.album(String(album.id))} className="profile-album">
            {album.cover
              ? <img src={album.cover} alt="" />
              : <span className="profile-album-art" aria-hidden="true" />}
            <strong>{album.title}</strong>
            {album.release_date && <small>{album.release_date.slice(0, 4)}</small>}
          </Link>
        </li>
      ))}
    </ul>
  );
}