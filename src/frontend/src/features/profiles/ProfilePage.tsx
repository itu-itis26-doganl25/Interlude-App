// Owner: C (Sudenaz). Profile pages for listeners and musicians (WBS-4.2, FR-12, FR-13).

import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { releaseYear } from '../catalogue/format';
import {
  Cover, CoverLink, EmptyState, ErrorState, LoadingState, SongList, SongRow,
} from '../catalogue/shared';
import type { SongRowData } from '../catalogue/shared';
import { PublicPlaylists } from '../playlists/PublicPlaylists';
import { getMyProfile, getProfile, isMusicianProfile } from './api';
import type { AlbumCard, ListenerProfile, MusicianProfile, Profile, SongCard } from './api';
import { AllAboutCard } from './AllAboutArtist';
import { Avatar } from './Avatar';
import { FollowButton } from './FollowButton';
import { FollowedArtists } from './FollowedArtists';
import { OnRepeat } from './OnRepeat';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; profile: Profile }
  | { status: 'not-found' }
  | { status: 'error' };

/** How many songs "Recently played" shows. */
const RECENT_SHOWN = 5;

const ROLE_LABELS = { listener: 'LISTENER', musician: 'MUSICIAN', admin: 'ADMIN' } as const;

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function toSongRow(song: SongCard & { is_liked?: boolean }): SongRowData {
  return {
    id: song.id,
    title: song.title,
    artist: { id: song.artist.id, username: song.artist.username },
    album: song.album?.id ?? null,
    album_title: song.album?.title ?? null,
    genres: [],
    cover: song.cover,
    duration_seconds: song.duration_seconds,
    is_liked: song.is_liked, // the row shows a heart when it is known
  };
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
  const [attempt, setAttempt] = useState(0);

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
  }, [id, attempt]);

  if (state.status === 'loading') {
    return <section className="page-container cat-page"><LoadingState label="Loading profile…" /></section>;
  }
  if (state.status === 'error') {
    return (
      <section className="page-container cat-page">
        <ErrorState
          message="The profile could not be loaded."
          onRetry={() => {
            setState({ status: 'loading' });
            setAttempt((count) => count + 1);
          }}
        />
      </section>
    );
  }
  if (state.status === 'not-found') {
    return (
      <section className="page-container cat-page">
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
    <section className="page-container cat-page" aria-labelledby="profile-name">
      {saved && profile.is_me && (
        <p className="auth-banner auth-banner-success" role="status">Your profile was saved.</p>
      )}
      <ProfileHeader profile={profile} followers={followers} following={following}
        onFollowChange={(isFollowing, count) =>
          setFollowers((current) => count ?? current + (isFollowing ? 1 : -1))} />
      {profile.is_me && <OnRepeat />}
      {isMusicianProfile(profile)
        ? <MusicianSections profile={profile} />
        : (
          <ListenerSections profile={profile}
            onArtistFollowChange={(isFollowing, count) => {
              // The server's count belongs to the artist; only my own "following" moves here.
              if (count === undefined) setFollowing((current) => current + (isFollowing ? 1 : -1));
            }} />
        )}
      <PublicPlaylists userId={profile.user.id} isMe={profile.is_me} />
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
    <header className="cat-hero profile-hero">
      <Avatar person={user} size="xl" />
      <div className="cat-hero-main">
        <span className="profile-role">{ROLE_LABELS[user.role]}</span>
        <h1 id="profile-name" className="page-heading cat-hero-title">
          {user.display_name || user.username}
        </h1>
        <p className="cat-hero-meta">
          <span className="profile-username">@{user.username}</span>
          <span aria-hidden="true"> · </span>
          <Link to={followersPath}>{plural(followers, 'follower')}</Link>
          <span aria-hidden="true"> · </span>
          <Link to={followingPath}>{`${following} following`}</Link>
        </p>
        {profile.bio && <p className="cat-description">{profile.bio}</p>}
        {profile.links.length > 0 && (
          <ul className="profile-links">
            {profile.links.map((link) => (
              <li key={link.url}>
                <a href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a>
              </li>
            ))}
          </ul>
        )}
        <div className="cat-hero-actions">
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
      {/* Empty on someone else's profile (or hidden by them): no section at all. */}
      {(profile.is_me || profile.recently_played.length > 0) && (
        <section className="profile-section" aria-labelledby="recent-title">
          <h2 id="recent-title">Recently played</h2>
          {profile.recently_played.length > 0
            ? <ProfileSongs songs={profile.recently_played.slice(0, RECENT_SHOWN)} label="Recently played" />
            : <EmptyState>Nothing played yet.</EmptyState>}
        </section>
      )}
      <FollowedArtists userId={profile.user.id} isMe={profile.is_me}
        artists={profile.followed_artists}
        // The buttons change who I follow, so only my own page's count moves.
        onFollowChange={profile.is_me ? onArtistFollowChange : () => {}} />
    </>
  );
}

function MusicianSections({ profile }: { profile: MusicianProfile }) {
  if (profile.popular_songs.length === 0 && profile.albums.length === 0) {
    return (
      <section className="profile-section">
        <EmptyState>No releases yet.</EmptyState>
      </section>
    );
  }
  return (
    <>
      {profile.popular_songs.length > 0 && (
        <section className="profile-section" aria-labelledby="popular-title">
          <h2 id="popular-title">Popular songs</h2>
          <ProfileSongs songs={profile.popular_songs} label="Popular songs" />
        </section>
      )}
      <AllAboutCard artist={profile.user} />
      {profile.albums.length > 0 && (
        <section className="profile-section" aria-labelledby="albums-title">
          <h2 id="albums-title">Albums</h2>
          <AlbumGrid albums={profile.albums} />
        </section>
      )}
    </>
  );
}

function ProfileSongs({ songs, label }: { songs: SongCard[]; label: string }) {
  return (
    <SongList label={label}>
      {songs.map((song) => <SongRow key={song.id} song={toSongRow(song)} />)}
    </SongList>
  );
}

function AlbumGrid({ albums }: { albums: AlbumCard[] }) {
  return (
    <div className="cat-album-grid">
      {albums.map((album) => (
        <article key={album.id} className="cat-album-card">
          <CoverLink to={links.album(String(album.id))}>
            <Cover src={album.cover} seed={album.id} icon="disc" size="lg" />
          </CoverLink>
          <Link className="cat-album-title" to={links.album(String(album.id))}>{album.title}</Link>
          {album.release_date && <span className="cat-muted">{releaseYear(album.release_date)}</span>}
        </article>
      ))}
    </div>
  );
}