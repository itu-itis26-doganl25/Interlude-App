// A live room as a card: the song it plays (cover, title, artist and a ticking
// timestamp) and how full it is, as ten people that turn white as they fill.
// Used on the home page and the rooms list. The tint is picked by room id.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { formatDuration } from '../catalogue/format';
import type { Room, RoomNowPlaying } from './api';
import { coverPlaceholderClass, gradientFor } from './gradientCut';
import './roomTile.css';

/** People drawn for the room's fullness. */
const SEATS = 10;

/** The position now: it moves on while the room plays, and stops at the song's end. */
function usePosition(playing: RoomNowPlaying | null | undefined, songId: number | undefined) {
  // The time this playback snapshot arrived. New data (another song, a seek, pause or
  // play, a refresh) starts counting again from its own position, not from page load.
  const snapshot = playing
    ? `${songId}|${playing.position_seconds}|${playing.is_playing}|${playing.duration_seconds}`
    : '';
  const [base, setBase] = useState(() => ({ snapshot, at: Date.now() }));
  const [now, setNow] = useState(base.at);
  if (base.snapshot !== snapshot) {
    const at = Date.now();
    setBase({ snapshot, at });
    setNow(at);
  }
  const ticking = Boolean(playing?.is_playing);
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [ticking, snapshot]);
  if (!playing) return 0;
  const moved = playing.is_playing ? Math.max(0, now - base.at) / 1000 : 0;
  const position = playing.position_seconds + moved;
  return playing.duration_seconds ? Math.min(position, playing.duration_seconds) : position;
}

function Seats({ count, capacity }: { count: number; capacity: number }) {
  const filled = capacity > 0 ? Math.min(SEATS, Math.ceil((count / capacity) * SEATS)) : 0;
  return (
    <p className="room-tile-seats" aria-label={`${count}/${capacity} participants`}>
      <span className="room-tile-people" aria-hidden="true">
        {Array.from({ length: SEATS }, (_, index) => (
          <svg key={index} className={index < filled ? 'room-seat room-seat-on' : 'room-seat'} viewBox="0 0 12 16">
            <circle cx="6" cy="4" r="3" />
            <path d="M0.5 15.5c0-3.4 2.4-6 5.5-6s5.5 2.6 5.5 6z" />
          </svg>
        ))}
      </span>
      <span className="room-tile-seats-count" aria-hidden="true">{count}/{capacity}</span>
    </p>
  );
}

export function RoomTile({ room, showDescription = false }: { room: Room; showDescription?: boolean }) {
  const playing = room.now_playing;
  const song = room.current_song;
  const position = usePosition(playing, song?.id);
  const [coverFailed, setCoverFailed] = useState(false);
  const showCover = Boolean(playing?.cover) && !coverFailed;
  const progress = playing?.duration_seconds ? Math.min(100, (position / playing.duration_seconds) * 100) : 0;

  return (
    <li className="room-tile-item">
      <article className={`room-tile ${gradientFor(room.id)}`}>
        <header className="room-tile-head">
          <strong className="room-tile-name">{room.name}</strong>
          <p className="room-tile-host">Hosted by {room.host.username}</p>
          {showDescription && room.description && <p className="room-description">{room.description}</p>}
        </header>

        {song ? (
          <div className="room-tile-song">
            <span className={`room-tile-cover${showCover ? '' : ` ${coverPlaceholderClass(song.id)}`}`} aria-hidden="true">
              {showCover
                ? <img src={playing?.cover ?? ''} alt="" loading="lazy" onError={() => setCoverFailed(true)} />
                : <Icon name="music" />}
            </span>
            <span className="room-tile-song-text">
              <span className="room-tile-song-label">{playing?.is_playing === false ? 'Paused' : 'Now playing'}</span>
              <span className="room-tile-song-title" title={song.title}>{song.title}</span>
              {playing && <span className="room-tile-song-artist">{playing.artist}</span>}
            </span>
          </div>
        ) : (
          <p className="room-tile-now">No track playing</p>
        )}

        {song && playing && (
          <div className="room-tile-time">
            <span className="room-tile-bar" aria-hidden="true"><span style={{ width: `${progress}%` }} /></span>
            <span className="room-tile-clock">
              {formatDuration(position)} / {formatDuration(playing.duration_seconds)}
            </span>
          </div>
        )}

        <div className="room-tile-foot">
          <Seats count={room.participant_count} capacity={room.capacity} />
          <Link className="room-tile-link" to={links.room(String(room.id))}>
            View room
            <Icon name="arrow" width="16" height="16" />
          </Link>
        </div>
      </article>
    </li>
  );
}

export function RoomTiles({ rooms, showDescription }: { rooms: Room[]; showDescription?: boolean }) {
  return (
    <ul className="room-tiles">
      {rooms.map((room) => <RoomTile key={room.id} room={room} showDescription={showDescription} />)}
    </ul>
  );
}
