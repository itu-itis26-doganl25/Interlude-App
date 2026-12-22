// Contributor: A (Şevval). "All about <artist>": an automatic playlist of everything a musician
// has published, newest first. No playlist is stored; it is the songs API filtered by artist.

import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { allPages, MAX_PAGE_SIZE } from '../../lib/api/allPages';
import { catalogueApi } from '../catalogue/api';
import {
  CoverLink, EmptyState, ErrorState, LoadingState, LoadMore, SongList, SongRow,
} from '../catalogue/shared';
import { useLoad } from '../catalogue/useLoad';
import { useMorePages } from '../catalogue/useMorePages';
import { SaveArtistPlaylistButton } from '../library/SaveButton';
import { usePlayer } from '../player/PlayerContext';
import { PlaylistCover } from '../playlists/PlaylistDialogs';
import { getProfile } from './api';
import type { Person } from './api';
import { ALL_ABOUT_CREATOR, allAboutTitle } from './allAbout';
import '../catalogue/catalogue.css';
import '../playlists/playlists.css';

function songCount(count: number): string {
  return `${count} ${count === 1 ? 'song' : 'songs'}`;
}

function fetchSongs(artistId: number, page: number, pageSize?: number) {
  return catalogueApi.songs({
    artist: artistId, published: true, ordering: '-created_at', page, pageSize,
  });
}

/** Play and Add to queue take every song, not only the ones loaded on the screen. */
function ListActions({ artist }: { artist: Person }) {
  const player = usePlayer();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = allAboutTitle(artist);

  async function withAllSongs(play: typeof player.enqueue) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      play(await allPages((page) => fetchSongs(artist.id, page, MAX_PAGE_SIZE)));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="round-button round-button-play"
        disabled={busy}
        aria-label={`Play ${title}`}
        data-tooltip="Play"
        onClick={() => void withAllSongs((songs) => player.playTracks(songs))}
      >
        <Icon name="play" className="icon-filled" />
      </button>
      <button
        type="button"
        className="round-button"
        disabled={busy}
        aria-label={`Add ${title} to queue`}
        data-tooltip="Add to queue"
        onClick={() => void withAllSongs((songs) => player.enqueue(songs))}
      >
        <Icon name="queue" />
      </button>
      <SaveArtistPlaylistButton artistId={artist.id} />
      {failed && <span className="all-about-error" role="alert">Couldn't load the songs. Try again.</span>}
    </>
  );
}

/** The card on a musician's profile. Nothing is shown while there is no published song. */
export function AllAboutCard({ artist }: { artist: Person }) {
  const [state] = useLoad(() => fetchSongs(artist.id, 1, 1), String(artist.id));
  // Extra, so it stays quiet: nothing while loading, nothing if it fails.
  if (state.status !== 'ready' || state.data.count === 0) return null;

  const title = allAboutTitle(artist);
  const to = links.musicianSongs(String(artist.id));
  return (
    <section className="profile-section" aria-label={title}>
      <article className="all-about-card">
        <CoverLink to={to}><PlaylistCover src={artist.avatar_url} seed={artist.id} className="all-about-cover" /></CoverLink>
        <div className="all-about-text">
          <h2><Link to={to}>{title}</Link></h2>
          <p>{ALL_ABOUT_CREATOR} · {songCount(state.data.count)}</p>
        </div>
        <div className="all-about-actions"><ListActions artist={artist} /></div>
      </article>
    </section>
  );
}

/** /musicians/:musicianId/songs */
export function AllAboutPage() {
  const { musicianId = '' } = useParams();
  const [state, retry] = useLoad(() => getProfile(musicianId), musicianId);

  if (state.status === 'loading') {
    return <section className="page-container cat-page"><LoadingState label="Loading songs…" /></section>;
  }
  if (state.status === 'error') {
    return (
      <section className="page-container cat-page">
        <ErrorState message="The songs could not be loaded." onRetry={retry} />
      </section>
    );
  }
  if (!state.data || state.data.user.role !== 'musician') {
    return (
      <section className="page-container cat-page">
        <h1 className="page-heading">Artist not found</h1>
        <p className="page-lede">This account does not exist or is no longer active.</p>
        <Link className="text-link" to={paths.home}>Back to home</Link>
      </section>
    );
  }
  return <AllAbout key={state.data.user.id} artist={state.data.user} />;
}

function AllAbout({ artist }: { artist: Person }) {
  const [state, retry] = useLoad(() => fetchSongs(artist.id, 1), String(artist.id));
  const fetchPage = useCallback((page: number) => fetchSongs(artist.id, page), [artist.id]);
  const songs = useMorePages(state.status === 'ready' ? state.data : null, fetchPage);
  const count = state.status === 'ready' ? state.data.count : null;

  return (
    <section className="playlist-page">
      <Link to={links.musician(String(artist.id))}>Back to profile</Link>

      <header className="playlist-header playlist-header-with-cover">
        <PlaylistCover src={artist.avatar_url} seed={artist.id} className="playlist-header-cover" />
        <div className="playlist-header-text">
          <h1>{allAboutTitle(artist)}</h1>
          <p>Created by {ALL_ABOUT_CREATOR}</p>
          {count !== null && <p>{songCount(count)}</p>}
        </div>
      </header>

      {count !== null && count > 0 && (
        <div className="playlist-form-row"><ListActions artist={artist} /></div>
      )}

      {state.status === 'loading' && <LoadingState label="Loading songs…" />}
      {state.status === 'error' && (
        <ErrorState message="The songs could not be loaded." onRetry={retry} />
      )}
      {count === 0 && <EmptyState>No songs yet.</EmptyState>}
      {songs.items.length > 0 && (
        <div>
          <SongList label="Songs">
            {songs.items.map((song) => <SongRow key={song.id} song={song} />)}
          </SongList>
          <LoadMore hasNext={songs.hasNext} loading={songs.loading} error={songs.error}
            onMore={songs.loadMore} label="songs" />
        </div>
      )}
    </section>
  );
}
