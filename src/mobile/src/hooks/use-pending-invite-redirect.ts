import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { takePendingInvite } from '@/stores/pending-invite';

/**
 * Opens a room link that arrived while nobody was signed in. With a restored
 * session the router opens the link itself, so only a real sign-in counts.
 */
export function usePendingInviteRedirect() {
  const { status } = useAuth();
  const router = useRouter();
  const wasSignedOut = useRef(false);

  useEffect(() => {
    if (status === 'unauthenticated') {
      wasSignedOut.current = true;
      return;
    }
    if (status !== 'authenticated' || !wasSignedOut.current) return;
    wasSignedOut.current = false;

    const invite = takePendingInvite();
    if (!invite) return;
    router.push({
      pathname: '/room/[id]',
      params: invite.inviteToken
        ? { id: invite.roomId, invite: invite.inviteToken }
        : { id: invite.roomId },
    });
  }, [status, router]);
}
