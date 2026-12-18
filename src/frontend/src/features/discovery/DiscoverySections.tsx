// Homepage discovery sections (WBS-7.5): live rooms, trending, new releases, recently played.
// Experimental acid UI: covers everywhere, a trending carousel, "On repeat" (your top
// songs of the last 30 days) and new songs from the artists you follow.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { useSession } from '../../auth/SessionContext';
import { Icon } from '../../components/Icon';
import type { IconName } from '../../components/Icon';
import { analyticsApi } from '../analytics/api';
import { catalogueApi } from '../catalogue/api';
import { usePlayer } from '../player/PlayerContext';
import type { PlayerTrack } from '../player/types';
import { getFollowing } from '../profiles/followApi';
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

function SectionHeading({ id, overline, title, children }: {
  id: string; overline: string; title: string; children?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <div>
        <span className="section-overline">{overline}</span>
        <h2 id={id}>{title}</h2>
      </div>
      {children}
    </div>
  );
}

/** Five cuts of the acid gradient; a room or a missing cover always gets the same one. */
const gradientFor = (id: number) => `disc-grad-${Math.abs(id) % 5}`;

function DiscoveryCover({ src, id, icon = 'music' }: { src: string | null; id: number; icon?: IconName }) {
  const [failed, setFailed] = useState<string | null>(null);
  const show = src && src !== failed;
  return (
    <span className={`disc-cover${show ? '' : ` disc-cover-empty ${gradientFor(id)}`}`}>
      {show
        ? <img src={src} alt="" loading="lazy" onError={() => setFailed(src)} />
        : <Icon name={icon} aria-hidden="true" />}
    </span>
  );
}

function toTrack(song: DiscoverySong): PlayerTrack {
  return {
    id: song.id,
    title: song.title,
    artist: song.artist,
    duration_seconds: song.duration_seconds,
    cover: song.cover,
  };
}

/** A song as a cover card. Play starts the whole row from this song. */
function SongCard({ song, songs, index, rank }: {
  song: DiscoverySong; songs: DiscoverySong[]; index: number; rank?: number;
}) {
  const player = usePlayer();
  return (
    <li className="disc-card">
      <div className="disc-card-art">
        <DiscoveryCover src={song.cover} id={song.id} />
        {rank !== undefined && <span className="disc-rank">{rank}</span>}
        <button
          type="button"
          className="round-button round-button-play disc-card-play"
          aria-label={`Play ${song.title}`}
          onClick={() => player.playTracks(songs.map(toTrack), index)}
        >
          <Icon name="play" className="icon-filled" />
        </button>
      </div>
      <Link className="disc-card-title discovery-link" to={links.track(String(song.id))}>
        {song.title}
      </Link>
      <span className="discovery-artist">{song.artist.username}</span>
    </li>
  );
}

function SongCards({ songs, labelId, ranked = false, layout = 'grid' }: {
  songs: DiscoverySong[]; labelId: string; ranked?: boolean; layout?: 'grid' | 'row';
}) {
  const items = songs.map((song, index) => (
    <SongCard key={song.id} song={song} songs={songs} index={index} rank={ranked ? index + 1 : undefined} />
  ));
  const className = layout === 'grid' ? 'disc-grid' : 'disc-carousel-track';
  return ranked
    ? <ol className={className} aria-labelledby={labelId}>{items}</ol>
    : <ul className={className} aria-labelledby={labelId}>{items}</ul>;
}

/** Horizontal scroller with snap points and buttons for people without a trackpad. */
function Carousel({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (direction: -1 | 1) => {
    const node = ref.current;
    if (!node) return;
    node.scrollBy({ left: direction * node.clientWidth * 0.8, behavior: 'smooth' });
  };
  return (
    <div className="disc-carousel">
      <div className="disc-carousel-viewport" ref={ref}>{children}</div>
      <div className="disc-carousel-controls">
        <button type="button" className="round-button" aria-label={`Scroll ${label} back`} onClick={() => scroll(-1)}>
          <Icon name="arrow" className="icon-flip" />
        </button>
        <button type="button" className="round-button" aria-label={`Scroll ${label} forward`} onClick={() => scroll(1)}>
          <Icon name="arrow" />
        </button>
      </div>
    </div>
  );
}

function LiveRooms({ rooms }: { rooms: Room[] }) {
  return (
    <section aria-labelledby="discovery-rooms-title">
      <SectionHeading id="discovery-rooms-title" overline="LISTEN TOGETHER" title="Live rooms" />
      <ul className="disc-rooms">
        {rooms.map((room) => {
          const fill = room.capacity > 0 ? Math.min(100, (room.participant_count / room.capacity) * 100) : 0;
          return (
            <li className={`disc-room ${gradientFor(room.id)}`} key={room.id}>
              <span className="disc-room-live"><span className="kicker-dot" aria-hidden="true" /> Live</span>
              <strong className="disc-room-name">{room.name}</strong>
              <p className="disc-room-host">Hosted by {room.host.username}</p>
              <p className="disc-room-now">
                {room.current_song ? `Now playing: ${room.current_song.title}` : 'No track playing'}
              </p>
              <div className="disc-room-foot">
                <p className="disc-room-count" style={{ '--fill': `${fill}%` } as CSSProperties}>
                  {room.participant_count}/{room.capacity} participants
                </p>
                <Link className="disc-room-link" to={links.room(String(room.id))}>
                  View room
                  <Icon name="arrow" width="16" height="16" />
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Trending({ songs }: { songs: DiscoverySong[] }) {
  return (
    <section aria-labelledby="discovery-trending-title">
      <SectionHeading id="discovery-trending-title" overline="THIS WEEK" title="Trending this week" />
      <Carousel label="trending">
        <SongCards songs={songs} labelId="discovery-trending-title" ranked layout="row" />
      </Carousel>
    </section>
  );
}

function AlbumCards({ albums }: { albums: DiscoveryAlbum[] }) {
  return (
    <ul className="disc-grid" aria-labelledby="discovery-new-albums-title">
      {albums.map((album) => (
        <li className="disc-card" key={album.id}>
          <div className="disc-card-art">
            <DiscoveryCover src={album.cover} id={album.id + 2} icon="disc" />
          </div>
          <Link className="disc-card-title discovery-link" to={links.album(String(album.id))}>
            {album.title}
          </Link>
          <span className="discovery-artist">{album.artist.username}</span>
          <span className="disc-card-meta">{`${album.song_count} ${album.song_count === 1 ? 'song' : 'songs'}`}</span>
        </li>
      ))}
    </ul>
  );
}

function NewReleases({ songs, albums }: { songs: DiscoverySong[]; albums: DiscoveryAlbum[] }) {
  return (
    <section aria-labelledby="discovery-new-title">
      <SectionHeading id="discovery-new-title" overline="FRESH" title="New releases" />
      {songs.length > 0 && (
        <>
          <h3 className="discovery-subheading" id="discovery-new-songs-title">New songs</h3>
          <SongCards songs={songs} labelId="discovery-new-songs-title" />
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

function BrowseBlock({ before }: { before?: ReactNode }) {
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
      {before}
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
      <SectionHeading id="discovery-recent-title" overline="YOUR LISTENING" title="Recently played" />
      {state.status === 'error' ? (
        <LoadError message={state.message} onRetry={retry} />
      ) : (
        <Carousel label="recently played">
          <SongCards songs={state.data} labelId="discovery-recent-title" layout="row" />
        </Carousel>
      )}
    </section>
  );
}

const loadOnRepeat = async (): Promise<DiscoverySong[]> => {
  const stats = await analyticsApi.listenerStats('30d');
  return stats.top_songs.map(({ song }) => ({
    id: song.id, title: song.title, artist: song.artist, cover: song.cover,
    album: null, album_title: null, genre: '', duration_seconds: null,
  }));
};

/** Your most played songs of the last 30 days. Extra, so it stays quiet when it can't load. */
function OnRepeatBlock() {
  const { state } = useLoad(loadOnRepeat, '');
  if (state.status !== 'ready' || state.data.length === 0) return null;
  return (
    <section aria-labelledby="discovery-repeat-title">
      <SectionHeading id="discovery-repeat-title" overline="LAST 30 DAYS" title="On repeat">
        <Link className="text-link" to={paths.stats}>Your stats</Link>
      </SectionHeading>
      <SongCards songs={state.data} labelId="discovery-repeat-title" ranked />
    </section>
  );
}

/** Newest songs of up to 8 musicians you follow, 4 each, newest first. */
async function loadFollowedReleases(userId: string): Promise<DiscoverySong[]> {
  const following = await getFollowing(userId);
  const musicians = following.results.filter((person) => person.role === 'musician').slice(0, 8);
  const pages = await Promise.all(musicians.map((artist) =>
    catalogueApi.songs({ artist: artist.id, ordering: '-created_at', pageSize: 4 })
      .catch(() => ({ results: [] }))));
  return pages
    .flatMap((page) => page.results)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 12)
    .map((song) => ({
      id: song.id, title: song.title, artist: song.artist, album: song.album,
      album_title: song.album_title, genre: song.genres[0] ?? '', cover: song.cover,
      duration_seconds: song.duration_seconds,
    }));
}

function FollowedReleasesBlock({ userId }: { userId: string }) {
  const load = useCallback(() => loadFollowedReleases(userId), [userId]);
  const { state } = useLoad(load, '');
  if (state.status !== 'ready' || state.data.length === 0) return null;
  return (
    <section aria-labelledby="discovery-followed-title">
      <SectionHeading id="discovery-followed-title" overline="ARTISTS YOU FOLLOW" title="From your artists" />
      <Carousel label="releases from artists you follow">
        <SongCards songs={state.data} labelId="discovery-followed-title" layout="row" />
      </Carousel>
    </section>
  );
}

export function DiscoverySections() {
  const { session } = useSession();
  const userId = session.status === 'authenticated' && session.userId !== 'preview-only'
    ? session.userId
    : null;

  return (
    <>
      <BrowseBlock before={userId && <FollowedReleasesBlock userId={userId} />} />
      <RecentlyPlayedBlock />
      {userId && <OnRepeatBlock />}
    </>
  );
}
