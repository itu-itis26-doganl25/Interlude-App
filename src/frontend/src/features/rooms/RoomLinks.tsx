// Clickable people and songs on the room page. They open in a new tab: leaving
// the room page would stop the room audio and, after the grace period, take
// you out of the room.

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { links, paths } from '../../app/paths';
import type { RoomSong, RoomUser } from './api';

export function RoomUserLink({ user, userId, children, className }: {
  user: RoomUser;
  /** The signed-in user's id: their own name goes to their profile page. */
  userId: string | null;
  children?: ReactNode;
  className?: string;
}) {
  const own = String(user.id) === userId;
  return (
    <Link
      className={className ? `room-link ${className}` : 'room-link'}
      to={own ? paths.profile : links.user(String(user.id))}
      target="_blank"
      rel="noopener"
    >
      {children ?? user.username}
    </Link>
  );
}

export function RoomSongLink({ song, children }: { song: RoomSong; children?: ReactNode }) {
  return (
    <Link
      className="room-link song-name"
      to={links.track(String(song.id))}
      title={song.title}
      target="_blank"
      rel="noopener"
    >
      {children ?? song.title}
    </Link>
  );
}
