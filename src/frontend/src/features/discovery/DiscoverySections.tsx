// Homepage discovery sections (WBS-7.5): live rooms, new songs from the artists you follow,
// trending, new releases (albums and singles together), recently played.
// "On repeat" lives on your own profile (features/profiles/OnRepeat).

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { useSession } from '../../auth/SessionContext';
import { Icon } from '../../components/Icon';
import type { IconName } from '../../components/Icon';
import { catalogueApi } from '../catalogue/api';
import { formatDuration } from '../catalogue/format';
import { usePlayer } from '../player/PlayerContext';
import type { PlayerTrack } from '../player/types';
import { getFollowing } from '../profiles/followApi';
import { Cover, CoverLink } from '../catalogue/shared';
import '../catalogue/catalogue.css';
import { discoveryApi } from './api';
import type { BrowseFeed, DiscoveryAlbum, DiscoverySong } from './api';
import type { Room } from '../rooms/api';
import { RoomTiles } from '../rooms/RoomTile';
import { gradientFor } from '../rooms/gradientCut';
import { carouselTarget } from './carouselScroll';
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

function SectionHeading({ id, title, children }: {
  id: string; title: string; children?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <div>
        <h2 id={id}>{title}</h2>
      </div>
      {children}
    </div>
  );
}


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
function SongCard({ song, songs, index, rank, single = false }: {
  song: DiscoverySong; songs: DiscoverySong[]; index: number; rank?: number; single?: boolean;
}) {
  const player = usePlayer();
  return (
    <li className="disc-card">
      <div className="disc-card-art">
        <CoverLink to={links.track(String(song.id))}>
          <DiscoveryCover src={song.cover} id={song.id} />
        </CoverLink>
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
      <Link className="disc-card-title discovery-link" to={links.track(String(song.id))} title={song.title}>
        {song.title}
      </Link>
      <span className="discovery-artist">{song.artist.username}</span>
      {single && <span className="disc-card-meta">Single</span>}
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

/**
 * Horizontal scroller with snap points. The arrows sit on its edges, over the covers,
 * for people without a trackpad; each one fades out when there is nothing more that way.
 */
/** `twoRows`: the track is a two-row grid, so the arrows sit between the rows, not on the first row. */
function Carousel({ label, twoRows = false, children }: { label: string; twoRows?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ start: true, end: false });
  const update = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    const start = node.scrollLeft <= 2;
    const end = node.scrollLeft + node.clientWidth >= node.scrollWidth - 2;
    setEnds((previous) => previous.start === start && previous.end === end ? previous : { start, end });
  }, []);
  useEffect(() => {
    update();
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    // The viewport can stay the same size as more cards arrive. Observe the
    // intrinsic track width as well, so the arrows follow the actual content.
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, [update]);
  const scroll = (direction: -1 | 1) => {
    const node = ref.current;
    if (!node) return;
    const cards = Array.from(node.querySelectorAll<HTMLElement>('.disc-carousel-track > .disc-card'));
    const firstLeft = cards[0]?.getBoundingClientRect().left ?? 0;
    const columns = cards.map((card) => card.getBoundingClientRect().left - firstLeft);
    const left = carouselTarget(node.scrollLeft, node.clientWidth, node.scrollWidth, columns, direction);
    const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.scrollTo({ left, behavior: reduceMotion ? 'auto' : 'smooth' });
  };
  return (
    <div className={`disc-carousel${twoRows ? ' disc-carousel-two-rows' : ''}`}>
      <div className="disc-carousel-viewport" ref={ref} onScroll={update}
        tabIndex={ends.start && ends.end ? undefined : 0} role="region" aria-label={`Scroll ${label}`}>
        {children}
      </div>
      <button
        type="button"
        className="round-button disc-carousel-arrow disc-carousel-back"
        data-hidden={ends.start || undefined}
        disabled={ends.start}
        aria-label={`Scroll ${label} back`}
        onClick={() => scroll(-1)}
      >
        <Icon name="arrow" className="icon-flip" />
      </button>
      <button
        type="button"
        className="round-button disc-carousel-arrow disc-carousel-forward"
        data-hidden={ends.end || undefined}
        disabled={ends.end}
        aria-label={`Scroll ${label} forward`}
        onClick={() => scroll(1)}
      >
        <Icon name="arrow" />
      </button>
    </div>
  );
}

function LiveRooms({ rooms }: { rooms: Room[] }) {
  return (
    <section aria-labelledby="discovery-rooms-title">
      <SectionHeading id="discovery-rooms-title" title="Live rooms" />
      <RoomTiles rooms={rooms} />
    </section>
  );
}

function Trending({ songs }: { songs: DiscoverySong[] }) {
  return (
    <section aria-labelledby="discovery-trending-title">
      <SectionHeading id="discovery-trending-title" title="Trending this week" />
      <Carousel label="trending">
        <SongCards songs={songs} labelId="discovery-trending-title" ranked layout="row" />
      </Carousel>
    </section>
  );
}

/** A release carousel uses two rows only when there are enough cards. */
const TWO_ROW_MIN = 6;

function ReleaseAlbumCard({ album }: { album: DiscoveryAlbum }) {
  return (
    <li className="disc-card">
      <article className="disc-card-body">
        <div className="disc-card-art">
          <CoverLink to={links.album(String(album.id))}>
            <Cover src={album.cover} seed={album.id} icon="disc" size="lg" />
          </CoverLink>
        </div>
        <Link className="disc-card-title discovery-link" to={links.album(String(album.id))} title={album.title}>
          {album.title}
        </Link>
        <span className="discovery-artist">{album.artist.username}</span>
        <span className="disc-card-meta">Album · {album.song_count} {album.song_count === 1 ? 'song' : 'songs'}</span>
      </article>
    </li>
  );
}

type Release =
  | { kind: 'album'; album: DiscoveryAlbum; date: number }
  | { kind: 'single'; song: DiscoverySong; date: number };

/** With an older backend, interleave the separately ordered lists instead of
 * pretending we know a song's release date. New backends provide exact dates. */
function releasesOf(feed: BrowseFeed): Release[] {
  const singles = feed.new_singles ?? feed.new_songs.filter((song) => song.album === null);
  const albums: Release[] = feed.new_albums.map((album) => ({
    kind: 'album', album, date: Date.parse(album.created_at),
  }));
  const songs: Release[] = singles.map((song) => ({
    kind: 'single', song,
    date: 'created_at' in song && typeof song.created_at === 'string' ? Date.parse(song.created_at) : NaN,
  }));
  const mixed: Release[] = [];
  for (let i = 0; i < Math.max(albums.length, songs.length); i++) {
    if (albums[i]) mixed.push(albums[i]);
    if (songs[i]) mixed.push(songs[i]);
  }
  return mixed.every((release) => Number.isFinite(release.date))
    ? mixed.sort((a, b) => b.date - a.date)
    : mixed;
}

/** Songs as a list (two columns when there is room). Play starts the list from this song. */
export function SongList({ songs, labelId, ranked = false }: {
  songs: DiscoverySong[]; labelId: string; ranked?: boolean;
}) {
  const player = usePlayer();
  return (
    <ol className={`disc-song-list${ranked ? ' disc-song-list-ranked' : ''}`} aria-labelledby={labelId}>
      {songs.map((song, index) => (
        <li className="disc-song-row" key={song.id}>
          {ranked && <span className="disc-song-rank" aria-hidden="true">{index + 1}</span>}
          <div className="disc-song-art">
            <CoverLink to={links.track(String(song.id))}>
              <DiscoveryCover src={song.cover} id={song.id} />
            </CoverLink>
            <button
              type="button"
              className="disc-song-play"
              aria-label={`Play ${song.title}`}
              onClick={() => player.playTracks(songs.map(toTrack), index)}
            >
              <Icon name="play" className="icon-filled" />
            </button>
          </div>
          <span className="disc-song-text">
            <Link className="disc-song-title discovery-link" to={links.track(String(song.id))} title={song.title}>{song.title}</Link>
            <span className="discovery-artist">{song.artist.username}</span>
          </span>
          {/* The column stays for a single, so the length is always at the right edge. */}
          <span className="disc-song-album">
            {song.album_title && song.album !== null && (
              <Link className="discovery-link" to={links.album(String(song.album))}>{song.album_title}</Link>
            )}
          </span>
          {song.duration_seconds !== null && (
            <span className="disc-song-time">{formatDuration(song.duration_seconds)}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

function NewReleases({ releases }: { releases: Release[] }) {
  const singles = releases.flatMap((release) => release.kind === 'single' ? [release.song] : []);
  const twoRows = releases.length > TWO_ROW_MIN;
  return (
    <section aria-labelledby="discovery-new-title">
      <SectionHeading id="discovery-new-title" title="New releases" />
      <Carousel label="new releases" twoRows={twoRows}>
        <ul className={`disc-carousel-track${twoRows ? ' disc-carousel-grid' : ''}`}
          aria-labelledby="discovery-new-title">
          {releases.map((release) => release.kind === 'album'
            ? <ReleaseAlbumCard key={`album-${release.album.id}`} album={release.album} />
            : <SongCard key={`single-${release.song.id}`} song={release.song}
                songs={singles} index={singles.indexOf(release.song)} single />)}
        </ul>
      </Carousel>
    </section>
  );
}

function BrowseBlock({ afterRooms }: { afterRooms?: ReactNode }) {
  const { state, retry } = useLoad(discoveryApi.browse, 'Unable to load discovery.');

  if (state.status === 'loading') {
    return <p role="status" className="discovery-state">Loading discovery...</p>;
  }
  if (state.status === 'error') {
    return <LoadError message={state.message} onRetry={retry} />;
  }

  const feed = state.data;
  const releases = releasesOf(feed);
  if (feed.rooms.length === 0 && feed.trending.length === 0 && releases.length === 0) {
    return (
      <p className="discovery-state">
        Nothing here yet. <Link className="text-link" to={paths.catalogue}>Explore the catalogue</Link>
      </p>
    );
  }

  return (
    <>
      {feed.rooms.length > 0 && <LiveRooms rooms={feed.rooms} />}
      {afterRooms}
      {feed.trending.length > 0 && <Trending songs={feed.trending} />}
      {releases.length > 0 && <NewReleases releases={releases} />}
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
      <SectionHeading id="discovery-recent-title" title="Recently played" />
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
      <SectionHeading id="discovery-followed-title" title="From your artists" />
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
      <BrowseBlock afterRooms={userId && <FollowedReleasesBlock userId={userId} />} />
      <RecentlyPlayedBlock />
    </>
  );
}
