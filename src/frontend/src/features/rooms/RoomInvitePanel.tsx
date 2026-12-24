// Owner: B (Lara Doğan). Room invitation links (WBS-9.5).

import { useState } from 'react';
import { links } from '../../app/paths';
import { roomsApi } from './api';

interface RoomInvitePanelProps {
  roomId: string;
  token: string | null;
  onTokenChange: (token: string) => void;
}

export function RoomInvitePanel({
  roomId,
  token,
  onTokenChange,
}: RoomInvitePanelProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const url = new URL(
    links.room(roomId),
    window.location.origin,
  );

  if (token) {
    url.searchParams.set('invite', token);
  }

  const inviteLink = token ? url.toString() : '';

  async function handleCopy() {
    if (!inviteLink || busy) return;

    setError('');
    setMessage('');

    try {
      await navigator.clipboard.writeText(inviteLink);
      setMessage('Invite link copied.');
    } catch {
      setError(
        'Unable to copy automatically. Select and copy the link manually.',
      );
    }
  }

  async function handleRegenerate() {
    if (busy) return;

    setBusy(true);
    setMessage('');
    setError('');

    try {
      const response = await roomsApi.regenerateInvite(roomId);
      onTokenChange(response.invite_token);
      setMessage('New invite link generated.');
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to regenerate invite link.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="room-panel room-invite-panel"
      aria-labelledby="invite-title"
    >
      <h2 id="invite-title">Invite people</h2>

      <p>Share this link with people you want to invite.</p>

      {token && (
        <input
          className="room-invite-input"
          aria-label="Invite link"
          value={inviteLink}
          readOnly
          onFocus={(event) => event.target.select()}
        />
      )}

      <div className="room-invite-actions">
        <button
          className="playlist-button playlist-button-primary"
          disabled={busy || !token}
          onClick={handleCopy}
        >
          Copy invite link
        </button>

        <button
          className="playlist-button"
          disabled={busy}
          onClick={handleRegenerate}
        >
          {busy ? 'Generating...' : 'Regenerate invite link'}
        </button>
      </div>

      <p>
        Regenerating the link invalidates the previous invitation.
        Existing participants are not affected.
      </p>

      {message && <p role="status">{message}</p>}
      {error && <p className="room-error" role="alert">{error}</p>}
    </section>
  );
}
