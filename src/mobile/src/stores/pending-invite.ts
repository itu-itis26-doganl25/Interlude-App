import type { InviteTarget } from '@/utils/invite-link';

/**
 * The latest room link that arrived and has not been opened yet. Kept in memory
 * only, because +native-intent runs outside React and cannot see who is signed in.
 */
let pending: InviteTarget | null = null;

export function setPendingInvite(invite: InviteTarget) {
  pending = invite;
}

export const peekPendingInvite = () => pending;

export function takePendingInvite(): InviteTarget | null {
  const invite = pending;
  pending = null;
  return invite;
}

export function clearPendingInvite(roomId: string) {
  if (pending?.roomId === roomId) pending = null;
}
