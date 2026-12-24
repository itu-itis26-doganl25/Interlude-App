import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '../app/paths';
import { Icon } from '../components/Icon';
import { DiscoverySections } from '../features/discovery/DiscoverySections';
import { usePlayer } from '../features/player/PlayerContext';
import { useRoomPlayback } from '../features/rooms/roomPlayback';

/** Equalizer bars beside the headline; they move faster while music plays (global.css). */
const BARS = Array.from({ length: 28 }, (_, index) => index);

export function HomePage() {
  const { status } = usePlayer();
  const room = useRoomPlayback();
  const playing = room ? room.playing : status === 'playing' || status === 'loading';
  return (
    <div className="page-container">
      <section className={`hero${playing ? ' hero-playing' : ''}`} aria-labelledby="home-title">
        <div className="hero-content">
          <h1 id="home-title">Find your rhythm.<br /><em>Share the moment.</em></h1>
          <p>Stream the catalogue, open a room, and hear the same second of the same track as your friends.</p>
          <div className="hero-actions">
            <Link className="button button-primary" to={paths.catalogue}>Explore music <Icon name="arrow" /></Link>
            <Link className="button button-ghost" to={paths.rooms}>Listening rooms</Link>
          </div>
        </div>
        <div className="hero-wave" aria-hidden="true">
          {BARS.map((bar) => <span key={bar} style={{ '--i': bar } as CSSProperties} />)}
        </div>
      </section>
      <DiscoverySections />
    </div>
  );
}
