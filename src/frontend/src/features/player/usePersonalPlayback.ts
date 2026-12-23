import { useRoomSession } from '../rooms/roomPlayback';
import { usePlayer } from './PlayerContext';

/** A selected personal track, not the previously selected track in room mode. */
export function usePersonalPlayback() {
  const player = usePlayer();
  const room = useRoomSession();
  const currentId = !room && (
    player.status === 'playing' || player.status === 'paused' || player.status === 'loading'
  ) ? player.track?.id : undefined;

  return { player, currentId };
}
