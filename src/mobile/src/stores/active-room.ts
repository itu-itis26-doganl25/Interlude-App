/** The room the user is in right now, so a second room is never joined silently. */
export interface ActiveRoom {
  roomId: string;
  /** Extra sentence for the confirmation, e.g. who becomes the host. */
  leaveNote(): string | null;
  /** Leaves the room and stops guarding its screen. */
  release(): void;
}

let active: ActiveRoom | null = null;

export const getActiveRoom = () => active;

/** Returns a function that gives the claim up, unless a newer room has taken over. */
export function claimActiveRoom(room: ActiveRoom): () => void {
  active = room;
  return () => {
    if (active === room) active = null;
  };
}
