// A live room as a gradient slab (experimental acid UI). Used on the home page and
// the rooms list. The gradient is picked by room id, so a room keeps its colours.

import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import type { Room } from './api';
import './roomTile.css';

export const gradientFor = (id: number) => `grad-cut-${Math.abs(id) % 5}`;

export function RoomTile({ room, showDescription = false }: { room: Room; showDescription?: boolean }) {
  const fill = room.capacity > 0 ? Math.min(100, (room.participant_count / room.capacity) * 100) : 0;
  return (
    <li className="room-tile-item">
      <article className={`room-tile ${gradientFor(room.id)}`}>
      <span className="room-tile-live"><span className="kicker-dot" aria-hidden="true" /> Live</span>
      <strong className="room-tile-name">{room.name}</strong>
      {showDescription && room.description && <p className="room-description">{room.description}</p>}
      <p className="room-tile-host">Hosted by {room.host.username}</p>
      <p className="room-tile-now">
        {room.current_song ? `Now playing: ${room.current_song.title}` : 'No track playing'}
      </p>
      <div className="room-tile-foot">
        <p className="room-tile-count" style={{ '--fill': `${fill}%` } as CSSProperties}>
          {room.participant_count}/{room.capacity} participants
        </p>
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
