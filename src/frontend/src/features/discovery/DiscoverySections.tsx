// Homepage discovery sections (WBS-7.5): live rooms, trending, new releases, recently played.

import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { Cover } from '../catalogue/shared';
import '../catalogue/catalogue.css';
import { discoveryApi } from './api';
import type { BrowseFeed, DiscoveryAlbum, DiscoverySong } from './api';
import type { Room } from '../rooms/api';
import './discovery.css';

type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T };

/** Loads once, and again after `retry`. A failure keeps the message the server sent. */
function useLoad<T>(load: () => Promise<T>, fallback: string) {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    load()
      .then((data) => {
        if (active) setState({ status: 'ready', data });
      })
      .catch((err: unknown) => {
        if (active) {
          setState({
            status: 'error',
            message: err instanceof Error && err.message ? err.message : fallback,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [load, fallback, attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  }, []);

  return { state, retry };
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="discovery-alert">
      <p>{message}</p>
      <button className="button button-ghost" type="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function SongList({
  songs,
  labelId,
  ranked = false,
}: {
  songs: DiscoverySong[];
  labelId: string;
  ranked?: boolean;
}) {
  const items = songs.map((song, index) => (
    <li className="discovery-row" key={song.id}>
      {ranked && <span className="discovery-rank">{index + 1}</span>}
      <Cover src={song.cover} size="sm" />
      <div className="discovery-row-text">
        <Link className="discovery-link" to={links.track(String(song.id))}>
          {song.title}
        </Link>
        <span className="discovery-artist">{song.artist.username}</span>
      </div>
    </li>
  ));

  return ranked ? (
    <ol className="discovery-list" aria-labelledby={labelId}>{items}</ol>
  ) : (
    <ul className="discovery-list" aria-labelledby={labelId}>{items}</ul>
  );
}

function LiveRooms({ rooms }: { rooms: Room[] }) {
  return (
    <section aria-labelledby="discovery-rooms-title">
      <div className="section-heading">
        <div>
          <span className="section-overline">LISTEN TOGETHER</span>
          <h2 id="discovery-rooms-title">Live rooms</h2>
        </div>
      </div>
      <div className="feature-grid">
        {rooms.map((room) => (
          <article className="feature-tile" key={room.id}>
            <span className="feature-icon feature-icon-peach">
              <Icon name="rooms" />
            </span>
            <strong>{room.name}</strong>
            <p>Hosted by {room.host.username}</p>
            <p>{room.participant_count}/{room.capacity} participants</p>
            <p>{room.current_song ? `Now playing: ${room.current_song.title}` : 'No track playing'}</p>
            <Link className="feature-action" to={links.room(String(room.id))}>
              View room
              <Icon name="arrow" width="16" height="16" />
            </Link>
          </article>
        ))}
      </div>
    </section>
  );
}

function Trending({ songs }: { songs: DiscoverySong[] }) {
  return (
    <section aria-labelledby="discovery-trending-title">
      <div className="section-heading">
        <div>
          <span className="section-overline">THIS WEEK</span>
          <h2 id="discovery-trending-title">Trending this week</h2>
        </div>
      </div>
      <SongList songs={songs} labelId="discovery-trending-title" ranked />
    </section>
  );
}

function AlbumCards({ albums }: { albums: DiscoveryAlbum[] }) {
  return (
    <div className="feature-grid">
      {albums.map((album) => (
        <article className="feature-tile" key={album.id}>
          <div className="discovery-album-cover">
            <Cover src={album.cover} icon="disc" size="lg" />
          </div>
          <strong>
            <Link className="discovery-link" to={links.album(String(album.id))}>
              {album.title}
            </Link>
          </strong>
          <p>{album.artist.username}</p>
          <p>{`${album.song_count} ${album.song_count === 1 ? 'song' : 'songs'}`}</p>
        </article>
      ))}
    </div>
  );
}

function NewReleases({ songs, albums }: { songs: DiscoverySong[]; albums: DiscoveryAlbum[] }) {
  return (
    <section aria-labelledby="discovery-new-title">
      <div className="section-heading">
        <div>
          <span className="section-overline">FRESH</span>
          <h2 id="discovery-new-title">New releases</h2>
        </div>
      </div>
      {songs.length > 0 && (
        <>
          <h3 className="discovery-subheading" id="discovery-new-songs-title">New songs</h3>
          <SongList songs={songs} labelId="discovery-new-songs-title" />
        </>
      )}
      {albums.length > 0 && (
        <>
          <h3 className="discovery-subheading" id="discovery-new-albums-title">New albums</h3>
          <AlbumCards albums={albums} />
        </>
      )}
    </section>
  );
}

function isEmpty(feed: BrowseFeed) {
  return (
    feed.rooms.length === 0 &&
    feed.trending.length === 0 &&
    feed.new_songs.length === 0 &&
    feed.new_albums.length === 0
  );
}

function BrowseBlock() {
  const { state, retry } = useLoad(discoveryApi.browse, 'Unable to load discovery.');

  if (state.status === 'loading') {
    return <p role="status" className="discovery-state">Loading discovery...</p>;
  }
  if (state.status === 'error') {
    return <LoadError message={state.message} onRetry={retry} />;
  }

  const feed = state.data;
  if (isEmpty(feed)) {
    return (
      <p className="discovery-state">
        Nothing here yet. <Link className="text-link" to={paths.catalogue}>Explore the catalogue</Link>
      </p>
    );
  }

  return (
    <>
      {feed.rooms.length > 0 && <LiveRooms rooms={feed.rooms} />}
      {feed.trending.length > 0 && <Trending songs={feed.trending} />}
      {(feed.new_songs.length > 0 || feed.new_albums.length > 0) && (
        <NewReleases songs={feed.new_songs} albums={feed.new_albums} />
      )}
    </>
  );
}

function RecentlyPlayedBlock() {
  const { state, retry } = useLoad(
    discoveryApi.recentlyPlayed,
    'Unable to load your recently played songs.',
  );

  if (state.status === 'loading') return null;
  if (state.status === 'ready' && state.data.length === 0) return null;

  return (
    <section aria-labelledby="discovery-recent-title">
      <div className="section-heading">
        <div>
          <span className="section-overline">YOUR LISTENING</span>
          <h2 id="discovery-recent-title">Recently played</h2>
        </div>
      </div>
      {state.status === 'error' ? (
        <LoadError message={state.message} onRetry={retry} />
      ) : (
        <SongList songs={state.data} labelId="discovery-recent-title" />
      )}
    </section>
  );
}

export function DiscoverySections() {
  return (
    <>
      <BrowseBlock />
      <RecentlyPlayedBlock />
    </>
  );
}
