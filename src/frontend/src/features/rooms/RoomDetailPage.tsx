// Owner: B (Lara Doğan). Room UI integration (WBS-9.2).

import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { paths } from '../../app/paths';
import { useSession } from '../../auth/SessionContext';
import { Icon } from '../../components/Icon';
import { roomsApi } from './api';
import type { RoomDetail } from './api';

export function RoomDetailPage() {
  const { roomId } = useParams();

  if (!roomId || !/^\d+$/.test(roomId)) {
    return (
      <div className="page-container">
        <h1 className="page-heading">Room not found</h1>
        <Link className="text-link" to={paths.rooms}>
          Back to rooms
        </Link>
      </div>
    );
  }

  return <RoomDetailContent key={roomId} roomId={roomId} />;
}

function RoomDetailContent({ roomId }: { roomId: string }) {
  const navigate = useNavigate();
  const { session } = useSession();

  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [reload, setReload] = useState(0);

  const userId = session.status === 'authenticated'
    ? String(session.userId)
    : null;

  const isParticipant = room?.participants.some(
    (participant) => String(participant.user.id) === userId,
  ) ?? false;

  const isHost = room
    ? String(room.host.id) === userId
    : false;

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError('');

    roomsApi.get(roomId)
      .then((response) => {
        if (active) setRoom(response);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load room.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [roomId, reload]);

  async function handleJoin() {
    if (busy) return;

    setBusy(true);
    setActionError('');

    try {
      const response = await roomsApi.join(roomId);

      if ('status' in response) {
        setPending(true);
        return;
      }

      setRoom(response);
      setPending(false);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Unable to join room.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleLeave() {
    if (busy) return;

    setBusy(true);
    setActionError('');

    try {
      await roomsApi.leave(roomId);
      navigate(paths.rooms);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Unable to leave room.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-container">
      <div className="page-eyebrow">
        <span className="eyebrow-line" /> TOGETHER
      </div>

      <Link className="text-link room-back" to={paths.rooms}>
        Back to rooms
      </Link>

      {loading && (
        <p role="status">Loading room...</p>
      )}

      {!loading && error && (
        <div className="room-error" role="alert">
          <h1 className="page-heading">Room unavailable</h1>
          <p>{error}</p>

          <button
            className="button button-ghost"
            onClick={() => setReload((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {!loading && !error && room && (
        <>
          <h1 className="page-heading">{room.name}</h1>

          <p className="page-lede">
            Hosted by {room.host.username}
            {' · '}
            {room.participant_count}/{room.capacity} participants
          </p>

          <div className="room-actions">
            {isHost && (
              <span className="room-host-tag">You are the host</span>
            )}

            {isParticipant ? (
              <button
                className="button room-leave-button"
                disabled={busy}
                onClick={handleLeave}
              >
                {busy ? 'Leaving...' : 'Leave room'}
              </button>
            ) : (
              <button
                className="button button-primary"
                disabled={
                  busy ||
                  pending ||
                  room.participant_count >= room.capacity
                }
                onClick={handleJoin}
              >
                {pending
                  ? 'Waiting for approval'
                  : busy
                    ? 'Joining...'
                    : room.participant_count >= room.capacity
                      ? 'Room is full'
                      : 'Join room'}
              </button>
            )}

            <button
              className="button button-ghost"
              disabled={busy}
              onClick={() => setReload((value) => value + 1)}
            >
              Refresh
            </button>
          </div>

          {actionError && (
            <p className="room-error" role="alert">
              {actionError}
            </p>
          )}

          <div className="room-detail-grid">
            <section
              className="room-panel"
              aria-labelledby="now-playing-title"
            >
              <span className="feature-icon feature-icon-lavender">
                <Icon name="music" />
              </span>

              <h2 id="now-playing-title">Now playing</h2>

              <p>
                {room.current_song?.title ?? 'No track playing'}
              </p>
            </section>

            <section
              className="room-panel"
              aria-labelledby="participants-title"
            >
              <h2 id="participants-title">Participants</h2>

              <p>
                {room.participant_count}/{room.capacity} in this room
              </p>

              <ul className="room-participants">
                {room.participants.map(({ user }) => (
                  <li key={user.id}>
                    <span className="room-avatar">
                      <Icon name="user" />
                    </span>

                    <span>{user.username}</span>

                    {user.id === room.host.id && (
                      <span className="room-host-tag">Host</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
