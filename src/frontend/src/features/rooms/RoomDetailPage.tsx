// Owner: B (Lara Doğan). Room UI integration (WBS-9.2).

import { useEffect, useRef, useState } from 'react';
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { paths } from '../../app/paths';
import { useSession } from '../../auth/SessionContext';
import { Icon } from '../../components/Icon';
import { roomsApi } from './api';
import type {
  JoinRequest,
  RoomDetail,
  RoomSnapshot,
  RoomParticipant,
  RoomUser,
} from './api';
import { ApiError } from '../../lib/api/client';
import { useRoomSocket } from './useRoomSocket';
import { RoomInvitePanel } from './RoomInvitePanel';
import type { RoomSocketMessage } from './useRoomSocket';

function roomErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'room_private':
        return 'This room is private. Ask the host for an invite link.';
      case 'room_full':
        return 'This room is full.';
      case 'room_banned':
        return 'You cannot join this room.';
    }
  }

  return error instanceof Error ? error.message : fallback;
}

export function RoomDetailPage() {
  const { roomId } = useParams();
  const [searchParams] = useSearchParams();
  const invite = searchParams.get('invite') || undefined;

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

  return (
    <RoomDetailContent
      key={`${roomId}:${invite ?? ''}`}
      roomId={roomId}
      invite={invite}
    />
  );
}

function RoomDetailContent({
  roomId,
  invite,
}: {
  roomId: string;
  invite?: string;
}) {
  const navigate = useNavigate();
  const { session } = useSession();

  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [decisionId, setDecisionId] = useState<number | null>(null);
  const cancellingRef = useRef(false);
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

    roomsApi.get(roomId, invite)
      .then((response) => {
        if (active) setRoom(response);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            roomErrorMessage(err, 'Unable to load room.'),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [roomId, reload, invite]);

  function handleSocketMessage({
    type,
    payload,
  }: RoomSocketMessage) {
    switch (type) {
      case 'room.snapshot': {
        const snapshot = payload as unknown as RoomSnapshot;

        if (
          String(snapshot.id) !== roomId ||
          !Array.isArray(snapshot.participants)
        ) break;

        setRoom(snapshot);
        setRequests(snapshot.pending_requests ?? []);
        setDecisionId(null);
        setPending(null);
        setActionError('');
        break;
      }

      case 'join_request.pending':
        if (typeof payload.request_id === 'number') {
          setPending(payload.request_id);
        }
        break;

      case 'join_request.approved':
        // The following room.snapshot confirms membership.
        break;

      case 'join_request.declined':
        setActionError('Your join request was declined.');
        break;

      case 'join_request.created': {
        const request = payload.request as JoinRequest | undefined;

        if (request && typeof request.id === 'number') {
          setRequests((current) => [
            ...current.filter((item) => item.id !== request.id),
            request,
          ]);
        }
        break;
      }

      case 'join_request.resolved':
        setRequests((current) =>
          current.filter((item) => item.id !== payload.request_id),
        );
        setDecisionId(null);
        break;

      case 'participant.joined': {
        const participant = payload as unknown as RoomParticipant;

        if (!participant.user) break;

        setRoom((current) => {
          if (!current) return current;

          const participants = [
            ...current.participants.filter(
              (item) => item.user.id !== participant.user.id,
            ),
            participant,
          ];

          return {
            ...current,
            participants,
            participant_count: participants.length,
          };
        });
        break;
      }

      case 'participant.left': {
        const user = payload.user as RoomUser | undefined;

        if (!user) break;

        setRoom((current) => {
          if (!current) return current;

          const participants = current.participants.filter(
            (item) => item.user.id !== user.id,
          );

          return {
            ...current,
            participants,
            participant_count: participants.length,
          };
        });
        break;
      }

      case 'host.changed': {
        const host = payload.host as RoomUser | undefined;

        if (!host) break;

        setRoom((current) =>
          current
            ? {
                ...current,
                host,
                invite_token: current.host.id === host.id
                  ? current.invite_token
                  : null,
              }
            : current,
        );

        if (String(host.id) !== userId) {
          setRequests([]);
          setDecisionId(null);
        }
        break;
      }

      case 'room.closed':
        setPending(null);
        setRoom(null);
        setRequests([]);
        setError('This room is no longer available.');
        break;

      case 'error':
        setDecisionId(null);
        setActionError(
          payload.code === 'room_full'
            ? 'This room is full.'
            : typeof payload.message === 'string'
              ? payload.message
              : 'Unable to complete the room action.',
        );
        break;
    }
  }

  function handleSocketClose(code: number) {
    setRequests([]);
    setDecisionId(null);

    if (code === 4404) {
      setPending(null);
      setRoom(null);
      setError('This room is no longer available.');
      return;
    }

    if (code === 4401) {
      setPending(null);
      setRoom(null);
      setError('Your session is no longer valid. Please sign in again.');
      return;
    }

    if (code === 4403) {
      setPending(null);

      if (cancellingRef.current) return;

      if (pending !== null) {
        setActionError((current) =>
          current || 'Your join request is no longer active.',
        );
      } else {
        setRoom(null);
        setError('You no longer have access to this room.');
      }
    }
  }

  const { status: socketStatus, send } = useRoomSocket({
    roomId,
    enabled: userId !== null && (isParticipant || pending !== null),
    onMessage: handleSocketMessage,
    onClose: handleSocketClose,
  });

  async function handleCancelJoin() {
    if (busy || pending === null) return;

    setBusy(true);
    setActionError('');
    cancellingRef.current = true;

    try {
      await roomsApi.cancelJoin(roomId);
      setPending(null);
    } catch (err: unknown) {
      setActionError(
        roomErrorMessage(err, 'Unable to cancel join request.'),
      );
    } finally {
      cancellingRef.current = false;
      setBusy(false);
    }
  }

  function handleDecision(
    requestId: number,
    decision: 'approve' | 'decline',
  ) {
    if (!isHost || decisionId !== null) return;

    setActionError('');

    const sent = send(`join_request.${decision}`, {
      request_id: requestId,
    });

    if (sent) {
      setDecisionId(requestId);
    } else {
      setActionError('Room connection is unavailable. Please try again.');
    }
  }

  async function handleJoin() {
    if (busy) return;

    setBusy(true);
    setActionError('');

    try {
      const response = await roomsApi.join(roomId, invite);

      if ('status' in response) {
        setPending(response.request_id);
        return;
      }

      setRoom(response);
      setPending(null);
    } catch (err: unknown) {
      setActionError(
        roomErrorMessage(err, 'Unable to join room.'),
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

      <Link
        className="round-button room-back"
        to={paths.rooms}
        aria-label="Back to rooms"
        data-tooltip="Back to rooms"
      >
        <Icon name="arrow" className="icon-back" />
      </Link>

      {loading && (
        <p role="status">Loading room...</p>
      )}

      {!loading && error && (
        <div className="room-error" role="alert">
          <h1 className="page-heading">Room unavailable</h1>
          <p>{error}</p>

          <button
            className="playlist-button"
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
              <span className="room-label">You are the host</span>
            )}

            {isParticipant ? (
              <button
                type="button"
                className="round-button round-button-danger"
                disabled={busy}
                onClick={handleLeave}
                aria-label="Leave room"
                data-tooltip={busy ? 'Leaving...' : 'Leave room'}
              >
                <Icon name="leave" />
              </button>
            ) : (
              <button
                type="button"
                className="playlist-button playlist-button-primary"
                disabled={
                  busy ||
                  pending !== null ||
                  room.participant_count >= room.capacity
                }
                onClick={handleJoin}
              >
                {pending !== null ? 'Waiting for approval'
                  : busy
                    ? 'Joining...'
                    : room.participant_count >= room.capacity
                      ? 'Room is full'
                      : 'Join room'}
              </button>
            )}

            <button
              type="button"
              className="round-button"
              disabled={busy}
              onClick={() => setReload((value) => value + 1)}
              aria-label="Refresh room"
              data-tooltip="Refresh room"
            >
              <Icon name="refresh" />
            </button>
          </div>

          {actionError && (
            <p className="room-error" role="alert">
              {actionError}
            </p>
          )}

          <div className="room-access-summary">
            <span className="room-label">
              {room.is_private ? 'Private room' : 'Public room'}
            </span>

            {room.is_private && (
              <span className="room-label">
                {room.auto_approve
                  ? 'Auto-approve enabled'
                  : 'Host approval required'}
              </span>
            )}
          </div>

          {(isParticipant || pending !== null) && (
            <p className="room-connection" role="status">
              Room connection: {socketStatus}
            </p>
          )}

          {pending !== null && (
            <section className="room-panel" aria-labelledby="waiting-title">
              <h2 id="waiting-title">Waiting for approval</h2>
              <p>The host will review your join request.</p>

              <button
                className="playlist-button"
                disabled={busy}
                onClick={handleCancelJoin}
              >
                Cancel request
              </button>
            </section>
          )}

          {isHost && isParticipant && room.is_private && (
            <RoomInvitePanel
              roomId={roomId}
              token={room.invite_token}
              onTokenChange={(token) => {
                setRoom((current) =>
                  current && String(current.host.id) === userId
                    ? { ...current, invite_token: token }
                    : current,
                );
              }}
            />
          )}

          {isHost && room.is_private && !room.auto_approve && (
            <section className="room-panel room-approval-panel">
              <h2>Join requests ({requests.length})</h2>

              {requests.length === 0 ? (
                <p>No pending join requests.</p>
              ) : (
                <ul className="room-participants">
                  {requests.map((request) => (
                    <li key={request.id}>
                      <span>{request.user.username}</span>

                      <div className="room-request-actions">
                        <button
                          className="playlist-button playlist-button-primary"
                          disabled={
                            socketStatus !== 'connected' ||
                            decisionId !== null ||
                            room.participant_count >= room.capacity
                          }
                          onClick={() => handleDecision(request.id, 'approve')}
                        >
                          Approve
                        </button>

                        <button
                          className="playlist-button playlist-danger"
                          disabled={
                            socketStatus !== 'connected' ||
                            decisionId !== null
                          }
                          onClick={() => handleDecision(request.id, 'decline')}
                        >
                          Decline
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {pending === null && (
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
          )}
        </>
      )}
    </div>
  );
}
