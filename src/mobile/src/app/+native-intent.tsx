import { setPendingInvite } from '@/stores/pending-invite';
import { parseInviteLink } from '@/utils/invite-link';

/**
 * Called by Expo Router for incoming links on iOS and Android (not on web).
 * It only remembers room links; routing itself stays unchanged. It must not throw.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    const invite = parseInviteLink(path);
    if (invite) setPendingInvite(invite);
  } catch {
    // A bad link must never crash the app.
  }
  return path;
}
