import { RoomAtmosphere } from './RoomAtmosphere';
import type { Atmosphere } from './RoomAtmosphere';
// Owner: B (Lara Doğan). Room UI integration (WBS-9.2).

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { paths } from '../../app/paths';
import { useSession } from '../../auth/SessionContext';
import { Icon } from '../../components/Icon';
import { CHAT_PAGE_SIZE, roomsApi } from './api';
import { RoomChat } from './RoomChat';
import { SongRequestsPanel } from './SongRequestsPanel';
import { searchRequestSongs } from './songRequestSearch';
import type { PendingChatMessage } from './RoomChat';
import type {
  ChatMessage,
  ChatReply,
  JoinRequest,
  QueuedSong,
  RoomDetail,
  RoomSnapshot,
  RoomParticipant,
  RoomSong,
  RoomUser,
} from './api';
import { ApiError } from '../../lib/api/client';
import { useRoomSocket } from './useRoomSocket';
import { RoomInvitePanel } from './RoomInvitePanel';
import { RoomNowPlaying } from './RoomNowPlaying';
import { roomPlayback } from './roomPlayback';
import { RoomSongLink, RoomUserLink } from './RoomLinks';
import { RoomParticipantAvatar } from './RoomParticipantAvatar';
import type { RoomSocketMessage } from './useRoomSocket';

interface PendingSongAction {
  type: string;
  matches: (message: ChatMessage) => boolean;
  resolve: () => void;
  reject: (error: Error) => void;
  timeout: number;
}

function roomErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'room_private':
        return 'This room is private. Ask the host for an invite link.';
      case 'room_full':
        return 'This room is full.';
      case 'room_banned':
        return 'The host has banned you from this room.';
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

  // Chat (WBS-10.2)
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [queue, setQueue] = useState<QueuedSong[]>([]);
  const [songRequestMessages, setSongRequestMessages] =
    useState<ChatMessage[]>([]);
  const pendingSongAction = useRef<PendingSongAction | null>(null);
  // The host's "Add to queue": done when the queue shows one more of the song.
  const pendingQueueAdd = useRef<{
    songId: number;
    before: number;
    resolve: () => void;
    reject: (error: Error) => void;
    timeout: number;
  } | null>(null);

  const finishQueueAdd = useCallback((error?: string) => {
    const action = pendingQueueAdd.current;
    if (!action) return;
    pendingQueueAdd.current = null;
    window.clearTimeout(action.timeout);
    if (error) action.reject(new Error(error));
    else action.resolve();
  }, []);

  const finishSongAction = useCallback((error?: string) => {
    const action = pendingSongAction.current;
    if (!action) return;

    pendingSongAction.current = null;
    window.clearTimeout(action.timeout);

    if (error) action.reject(new Error(error));
    else action.resolve();
  }, []);
  const [outgoing, setOutgoing] = useState<PendingChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [atmosphere, setAtmosphere] =
    useState<Atmosphere | null>(null);

  // Clear temporary atmosphere effects.
  useEffect(() => {
    if (atmosphere !== 'party' && atmosphere !== 'cat') {
      return;
    }

    const timer = window.setTimeout(
      () => setAtmosphere(null),
      atmosphere === 'party' ? 6000 : 12000
    );

    return () => window.clearTimeout(timer);
  }, [atmosphere]);


  const [chatNotice, setChatNotice] = useState('');
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const nextClientId = useRef(0);
  const lastSentRef = useRef('');
  // Whispers (WBS-10.5): who the next message goes to, null for everyone.
  const [whisperTo, setWhisperTo] = useState<RoomUser | null>(null);
  // The message the next one answers (quoted above it).
  const [replyTo, setReplyTo] = useState<ChatReply | null>(null);
  const lastWasWhisperRef = useRef(false);
  // Set when the host kicks or bans us, so the close that follows says why.
  const removedRef = useRef<string | null>(null);
  // The error banner is from a playback command: the next playback change clears it.
  const playbackErrorRef = useRef(false);
  // Participant whose Whisper / Kick / Ban buttons are open.
  const [menuFor, setMenuFor] = useState<number | null>(null);

  const userId = session.status === 'authenticated'
    ? String(session.userId)
    : null;

  const isParticipant = room?.participants.some(
    (participant) => String(participant.user.id) === userId,
  ) ?? false;

  const isHost = room
    ? String(room.host.id) === userId
    : false;

  // Co-hosts control the music like the host: playback, the queue and song
  // requests. Moderation (kick, ban, join requests, invite) stays with the host.
  const isCohost = room?.participants.some(
    (participant) => String(participant.user.id) === userId && participant.is_cohost,
  ) ?? false;
  const controlsMusic = isHost || isCohost;

  // The person you are whispering to is no longer in the room. The whisper
  // stays selected (and unsent) until you stop it yourself, so a private draft
  // never goes to everyone by accident (WBS-10.5).
  const whisperLeft = whisperTo !== null && room !== null &&
    !room.participants.some((participant) => participant.user.id === whisperTo.id);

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

        setRoom((current) => ({
          ...snapshot,
          participants: snapshot.participants.map((participant) => {
            const previous = current?.participants.find(
              (item) => item.user.id === participant.user.id,
            );
            return previous
              ? { ...participant, user: { ...previous.user, ...participant.user } }
              : participant;
          }),
        }));
        setQueue(snapshot.queue ?? []);
        setOutgoing([]);

        // Pending requests are authoritative and independent of chat history.
        const recentRequests = (snapshot.recent_messages ?? [])
          .filter((message) => message.kind === 'request');

        const pendingRequests = snapshot.pending_song_requests
          ?? recentRequests.filter((message) => message.request_status === 'pending');

        setSongRequestMessages(mergeMessages(
          recentRequests.filter((message) => message.request_status !== 'pending'),
          pendingRequests,
        ));
        setRequests(snapshot.pending_requests ?? []);
        if (Array.isArray(snapshot.recent_messages)) {
          const recent = snapshot.recent_messages;
          // Keep earlier pages already loaded; the snapshot fills any gap.
          setMessages((current) => mergeMessages(
            current.filter((m) => recent.length > 0 && m.id < recent[0].id),
            recent,
          ));
          setHasEarlier((current) => current || recent.length >= CHAT_PAGE_SIZE);
        }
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
            {
              ...participant,
              user: {
                ...current.participants.find((item) => item.user.id === participant.user.id)?.user,
                ...participant.user,
              },
            },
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

      case 'participant.cohost': {
        const user = payload.user as RoomUser | undefined;

        if (!user) break;

        const cohost = payload.is_cohost === true;
        setRoom((current) =>
          current
            ? {
                ...current,
                participants: current.participants.map((item) =>
                  item.user.id === user.id ? { ...item, is_cohost: cohost } : item,
                ),
              }
            : current,
        );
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
                // The new host has every power; they stop being a co-host.
                participants: current.participants.map((item) =>
                  item.user.id === host.id ? { ...item, is_cohost: false } : item,
                ),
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

      case 'room.removed':
        // The socket closes with 4403 right after (WBS-10.5).
        removedRef.current = payload.banned
          ? 'The host banned you from this room.'
          : 'The host removed you from this room.';
        break;

      case 'room.closed':
        roomPlayback.stopListening(roomId);
        finishSongAction('This room is no longer available.');
        setQueue([]);
        setSongRequestMessages([]);
        setPending(null);
        setRoom(null);
        setRequests([]);
        setError('This room is no longer available.');
        break;

      case 'chat.message': {
        const message = payload.message as ChatMessage | undefined;
        if (!message || typeof message.id !== 'number') break;
        // The sender's socket gets its client_id back, inside the message.
        const echoed = (message as { client_id?: unknown }).client_id ?? payload.client_id;
        if (typeof echoed === 'string') {
          const clientId = echoed;
          setOutgoing((current) => current.filter((m) => m.clientId !== clientId));
        }
        setMessages((current) => mergeMessages(current, [message]));

        if (message.kind === 'request') {
          setSongRequestMessages((current) => mergeMessages(current, [message]));
        }

        if (pendingSongAction.current?.matches(message)) {
          finishSongAction();
        }

        break;
      }

      case 'song_request.updated': {
        const message = payload.message as ChatMessage | undefined;

        if (message?.kind !== 'request' || typeof message.id !== 'number') break;

        setSongRequestMessages((current) => mergeMessages(current, [message]));

        // Update loaded chat messages without inserting old requests into chat.
        setMessages((current) =>
          current.some((item) => item.id === message.id)
            ? mergeMessages(current, [message])
            : current,
        );

        if (pendingSongAction.current?.matches(message)) {
          finishSongAction();
        }

        break;
      }

      case 'playback.changed': {
        // The host loaded, played or paused a song (WBS-11.2). Playback works
        // again, so an earlier playback error no longer applies.
        if (playbackErrorRef.current) {
          playbackErrorRef.current = false;
          setActionError('');
        }
        const song = payload.song as RoomSong | null | undefined;
        if (song !== undefined && (song === null || typeof song.id === 'number')) {
          setRoom((current) =>
            current
              ? { ...current, current_song: song && { id: song.id, title: song.title } }
              : current,
          );
        }
        break;
      }

      case 'queue.changed':
        if (Array.isArray(payload.queue)) {
          const next = payload.queue as QueuedSong[];
          setQueue(next);
          const adding = pendingQueueAdd.current;
          if (adding && countSong(next, adding.songId) > adding.before) finishQueueAdd();
        }
        break;

      case 'error': {
        const action = typeof payload.action === 'string'
          ? payload.action
          : undefined;

        const code = typeof payload.code === 'string'
          ? payload.code
          : '';

        const message = typeof payload.message === 'string'
          ? payload.message
          : undefined;

        if (action === 'queue.add') {
          finishQueueAdd(message ?? 'Unable to add this song to the queue.');
          break;
        }

        const songAction = pendingSongAction.current;

        // Legacy fallback only for unambiguous song-request codes.
        const legacySongError = action === undefined && (
          (songAction?.type === 'song_request.create' &&
            code === 'already_requested') ||
          ((songAction?.type === 'song_request.approve' ||
            songAction?.type === 'song_request.reject') &&
            code === 'already_decided')
        );

        if (songAction && (
          action === songAction.type || legacySongError
        )) {
          finishSongAction(
            message ?? 'Unable to complete the song request action.',
          );
          break;
        }

        // Ignore a late error from a finished song request.
        if (action?.startsWith('song_request.')) break;

        // A chat message or whisper that was not posted: take it back into the box.
        if (
          action === 'chat.send' ||
          action === 'chat.whisper' ||
          (action === undefined && outgoing.length > 0 &&
            (code === 'slow_down' || code === 'message_invalid' ||
              (code === 'not_found' && lastWasWhisperRef.current)))
        ) {
          lastWasWhisperRef.current = false;
          // The message it answered is gone or private: send it as a plain one.
          if (code === 'message_invalid' && message?.includes('reply')) setReplyTo(null);
          setOutgoing((current) => current.slice(0, -1));
          setDraft((text) => text || lastSentRef.current);
          setChatNotice(
            code === 'slow_down'
              ? 'You are sending messages too fast. Wait a moment.'
              : code === 'not_found'
                ? 'That person is no longer in the room.'
                : code === 'message_invalid' && message?.includes('reply')
                  ? message
                : code === 'message_invalid'
                  ? 'Messages must be 1 to 500 characters.'
                  : message ?? 'Unable to send the message.',
          );
          break;
        }

        if (action === undefined ||
            action.startsWith('join_request.')) {
          setDecisionId(null);
        }

        playbackErrorRef.current = action?.startsWith('playback.') ?? false;
        setActionError(
          code === 'room_full'
            ? 'This room is full.'
            : message ?? 'Unable to complete the room action.',
        );
        break;
      }
    }
  }

  function handleSocketClose(code: number) {
    // Signed out, removed, left elsewhere or closed: the room audio stops too.
    roomPlayback.stopListening(roomId);
    finishSongAction('Room connection was closed.');
    finishQueueAdd('Room connection was closed.');
    setOutgoing([]);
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

      if (removedRef.current) {
        setRoom(null);
        setError(removedRef.current);
        return;
      }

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

  useEffect(() => {
    if (socketStatus !== 'connected') {
      finishSongAction('Room connection is unavailable.');
      finishQueueAdd('Room connection is unavailable.');
    }
  }, [socketStatus, finishSongAction, finishQueueAdd]);

  useEffect(() => {
    return () => {
      finishSongAction('Room connection was closed.');
      finishQueueAdd('Room connection was closed.');
    };
  }, [finishSongAction, finishQueueAdd]);

  function sendSongAction(
    type: string,
    payload: Record<string, unknown>,
    matches: (message: ChatMessage) => boolean,
  ): Promise<void> {
    if (!isParticipant || socketStatus !== 'connected') {
      return Promise.reject(new Error('Room connection is unavailable.'));
    }

    if (
      pendingSongAction.current ||
      decisionId !== null
    ) {
      return Promise.reject(
        new Error('Please wait for the current room action to finish.'),
      );
    }

    return new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        finishSongAction(
          'No confirmation received. Check the requests before retrying.',
        );
      }, 10000);

      pendingSongAction.current = {
        type,
        matches,
        resolve,
        reject,
        timeout,
      };

      try {
        if (!send(type, payload)) {
          finishSongAction('Room connection is unavailable.');
        }
      } catch {
        finishSongAction('Unable to send the request.');
      }
    });
  }

  function handleRequestSong(song: RoomSong): Promise<void> {
    return sendSongAction(
      'song_request.create',
      { song_id: song.id },
      (message) =>
        message.kind === 'request' &&
        message.request_status === 'pending' &&
        message.song?.id === song.id &&
        String(message.author?.id) === userId,
    );
  }

  function handleAddToQueue(song: RoomSong): Promise<void> {
    if (!controlsMusic) {
      return Promise.reject(new Error('Only the host and co-hosts can add songs to the queue.'));
    }
    if (socketStatus !== 'connected') {
      return Promise.reject(new Error('Room connection is unavailable.'));
    }
    if (pendingQueueAdd.current) {
      return Promise.reject(new Error('Please wait for the song to be added.'));
    }

    return new Promise<void>((resolve, reject) => {
      pendingQueueAdd.current = {
        songId: song.id,
        before: countSong(queue, song.id),
        resolve,
        reject,
        timeout: window.setTimeout(() => {
          finishQueueAdd('No confirmation received. Check the queue before retrying.');
        }, 10000),
      };
      if (!send('queue.add', { song_id: song.id })) {
        finishQueueAdd('Room connection is unavailable.');
      }
    });
  }

  // The host reorders the queue (WBS-9.6). The list changes when Django's
  // queue.changed arrives, so a refused move never shows a wrong order.
  function moveInQueue(itemId: number, to: number) {
    if (!controlsMusic) return;
    if (send('queue.move', { item_id: itemId, to })) setActionError('');
    else setActionError('Room connection is unavailable. Please try again.');
  }

  // Takes a song out of the queue; the list changes when queue.changed arrives.
  function removeFromQueue(itemId: number) {
    if (!controlsMusic) return;
    if (send('queue.remove', { item_id: itemId })) setActionError('');
    else setActionError('Room connection is unavailable. Please try again.');
  }

  function handleSongDecision(
    requestId: number,
    decision: 'approve' | 'reject',
  ): Promise<void> {
    if (!controlsMusic) {
      return Promise.reject(new Error('Only the host and co-hosts can decide requests.'));
    }

    return sendSongAction(
      `song_request.${decision}`,
      { request_id: requestId },
      (message) =>
        message.kind === 'request' &&
        message.id === requestId &&
        message.request_status === (
          decision === 'approve' ? 'queued' : 'rejected'
        ),
    );
  }

  function handleSendChat() {
    const text = draft.trim();
    if (!text) return;

    // Local atmosphere commands (never sent to the socket).
    switch (text.toLowerCase()) {
      case '/snow':
      case '/rain':
      case '/stars':
      case '/flowers':
      case '/fireflies':
      case '/bubbles':
      case '/lofi':
      case '/party':
      case '/fireworks':
      case '/newyear':
      case '/cat':
        setAtmosphere(
          text.toLowerCase().slice(1) as Atmosphere
        );
        setDraft('');
        setChatNotice('');
        return;

      case '/surprise': {
        const effects: Atmosphere[] = [
          'snow', 'rain', 'stars', 'flowers',
          'fireflies', 'bubbles', 'lofi', 'party',
        ];

        const choices = effects.filter(
          (effect) => effect !== atmosphere
        );

        setAtmosphere(
          choices[Math.floor(Math.random() * choices.length)]
        );
        setDraft('');
        setChatNotice('');
        return;
      }

      case '/off':
        setAtmosphere(null);
        setDraft('');
        setChatNotice('');
        return;

      case '/effects':
        setDraft('');
        setChatNotice(
          'Secret commands: /snow, /rain, /stars, /flowers, /fireflies, /bubbles, /lofi, /party, /fireworks, /newyear, /surprise, /off'
        );
        return;
    }

    if (whisperTo && whisperLeft) {
      setChatNotice(`${whisperTo.username} left the room. Your whisper was not sent.`);
      return;
    }

    nextClientId.current += 1;
    const clientId = `c${nextClientId.current}`;
    const to = whisperTo;
    const reply = replyTo;
    const replyField = reply ? { reply_to: reply.id } : {};
    const sent = to
      ? send('chat.whisper', { to: to.id, text, client_id: clientId, ...replyField })
      : send('chat.send', { text, client_id: clientId, ...replyField });
    if (!sent) {
      setChatNotice('Not connected. Try again in a moment.');
      return;
    }
    lastSentRef.current = text;
    lastWasWhisperRef.current = to !== null;
    setOutgoing((current) => [
      ...current, { clientId, text, ...(to ? { to } : {}), ...(reply ? { replyTo: reply } : {}) },
    ]);
    setDraft('');
    setChatNotice('');
    setReplyTo(null);
  }

  // Reply to a message. A whisper is answered with a whisper back to the other
  // person (only the two of you see it); anything else goes to everyone.
  function startReply(message: ChatMessage) {
    const { id, kind, author, text, song } = message;
    let notice = '';
    if (kind === 'whisper') {
      const other = String(author?.id) === userId ? message.recipient : author;
      if (!other) return;
      notice = changeAudience(other);
    } else if (whisperTo) {
      notice = changeAudience(null);
    }
    setReplyTo({ id, kind, author, text, song });
    setChatNotice(notice);
  }

  /**
   * Switch who the message box talks to. Text typed for a whisper is private: it never
   * carries over to everyone or to someone else, so it is cleared. Returns the notice to show.
   */
  function changeAudience(next: RoomUser | null): string {
    const leaving = whisperTo !== null && whisperTo.id !== next?.id;
    setWhisperTo(next);
    if (leaving && draft.trim()) {
      setDraft('');
      return 'Your whisper draft was cleared so it is not sent to anyone else.';
    }
    return '';
  }

  function stopWhisper() {
    setChatNotice(changeAudience(null));
    // A whisper can only be quoted in a whisper.
    setReplyTo((current) => (current?.kind === 'whisper' ? null : current));
  }

  function startWhisper(user: RoomUser) {
    const notice = changeAudience(user);
    // A quoted whisper can only be answered to the other person in it.
    setReplyTo((current) => {
      if (current?.kind !== 'whisper') return current;
      const quoted = messages.find((message) => message.id === current.id);
      const other = String(current.author?.id) === userId ? quoted?.recipient : current.author;
      return other?.id === user.id ? current : null;
    });
    setMenuFor(null);
    setChatNotice(notice);
  }

  // Kick and ban (WBS-10.5, FR-62): host only; the server confirms with participant.left.
  // The host makes someone a co-host or takes it back. The tag changes when
  // Django's participant.cohost arrives.
  function handleCohost(user: RoomUser, cohost: boolean) {
    if (!isHost) return;
    setMenuFor(null);
    if (send('participant.cohost', { user_id: user.id, cohost })) setActionError('');
    else setActionError('Room connection is unavailable. Please try again.');
  }

  function handleRemove(user: RoomUser, ban: boolean) {
    if (!isHost) return;
    setMenuFor(null);
    if (ban && !window.confirm(
      `Ban ${user.username}? They will not be able to join this room again.`,
    )) return;
    setActionError('');
    if (!send(ban ? 'participant.ban' : 'participant.kick', { user_id: user.id })) {
      setActionError('Room connection is unavailable. Please try again.');
    }
  }

  async function handleLoadEarlier() {
    if (loadingEarlier || messages.length === 0) return;
    setLoadingEarlier(true);
    try {
      const page = await roomsApi.messages(roomId, messages[0].id);
      setMessages((current) => mergeMessages(page.results, current));
      setHasEarlier(page.next_before !== null);
    } catch {
      setChatNotice('Could not load earlier messages.');
    } finally {
      setLoadingEarlier(false);
    }
  }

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

    if (pendingSongAction.current) {
      setActionError('Please wait for the song request action to finish.');
      return;
    }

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
      roomPlayback.stopListening(roomId);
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
    <div className="page-container room-detail-page">
      {atmosphere && isParticipant && room && !error && (
        <RoomAtmosphere effect={atmosphere} />
      )}

      <div className="room-toolbar">

      <Link
        className="round-button room-back"
        to={paths.rooms}
        aria-label="Back to rooms"
        data-tooltip="Back to rooms"
      >
        <Icon name="arrow" className="icon-back" />
      </Link>
</div>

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
          <div className="room-header">
<div className="room-heading-group">
<h1 className="page-heading">{room.name}</h1>

          {room.description && (
            <p className="room-description">{room.description}</p>
          )}


          <p className="page-lede">
            Hosted by <RoomUserLink user={room.host} userId={userId} />
            {' · '}
            {room.participant_count}/{room.capacity} participants
          </p>

          </div>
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
</div>

          {actionError && (
            <p className="room-error" role="alert">
              {actionError}
            </p>
          )}

          <div className="room-meta-row">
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

          </div>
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

          {pending === null && (
          <div className="room-detail-grid">
            <div className="room-main">
            <RoomNowPlaying
              roomId={roomId}
              roomName={room.name}
              enabled={userId !== null && isParticipant}
              fallbackSong={room.current_song}
              host={controlsMusic ? {
                queueLength: queue.length,
                connected: socketStatus === 'connected',
                onCommand: send,
              } : undefined}
            />




              {isParticipant ? (
                <RoomChat
                  avatars={Object.fromEntries(room.participants.map((item) => [item.user.id, item.user.avatar_url]))}
                  messages={messages}
                  pending={outgoing}
                  joinRequests={isHost ? requests : []}
                  userId={userId}
                  connected={socketStatus === 'connected'}
                  draft={draft}
                  notice={chatNotice}
                  canLoadEarlier={hasEarlier}
                  loadingEarlier={loadingEarlier}
                  canApprove={room.participant_count < room.capacity}
                  deciding={decisionId !== null}
                  onDraftChange={(text) => {
                    setDraft(text);
                    setChatNotice('');
                  }}
                  onSend={handleSendChat}
                  onLoadEarlier={handleLoadEarlier}
                  onDecide={handleDecision}
                  whisperTo={whisperTo}
                  whisperLeft={whisperLeft}
                  onStopWhisper={stopWhisper}
                  replyTo={replyTo}
                  onReply={startReply}
                  onCancelReply={() => setReplyTo(null)}
                  onSongDecision={controlsMusic ? handleSongDecision : undefined}
                />
              ) : (
                <p className="room-panel room-chat-locked">Join the room to chat.</p>
              )}
            </div>

            <aside className="room-sidebar">
              <section
                className="room-panel"
                aria-labelledby="participants-title"
              >
                <h2 id="participants-title">Participants</h2>

                <p>
                  {room.participant_count}/{room.capacity} in this room
                </p>

                <ul className="room-participants" aria-label="Participants">
                  {room.participants.map(({ user, is_cohost: cohost }) => {
                    const isMe = String(user.id) === userId;
                    const connected = socketStatus === 'connected';
                    return (
                      <li key={user.id}>
                        <RoomUserLink user={user} userId={userId} className="room-participant-person">
                          <RoomParticipantAvatar user={user} />
                          <span className="room-participant-name">{user.username}</span>
                        </RoomUserLink>

                        {user.id === room.host.id && (
                          <span className="room-host-tag">Host</span>
                        )}
                        {user.id !== room.host.id && cohost && (
                          <span className="room-host-tag room-cohost-tag">Co-host</span>
                        )}

                        {isParticipant && !isMe && (
                          <button
                            type="button"
                            className="room-participant-more"
                            aria-label={`Options for ${user.username}`}
                            aria-expanded={menuFor === user.id}
                            onClick={() => setMenuFor(
                              (current) => (current === user.id ? null : user.id),
                            )}
                          >
                            ⋯
                          </button>
                        )}

                        {isParticipant && !isMe && menuFor === user.id && (
                          <span className="room-participant-actions">
                            <button
                              type="button"
                              className="room-participant-action"
                              aria-label={`Whisper to ${user.username}`}
                              disabled={!connected}
                              onClick={() => startWhisper(user)}
                            >
                              Whisper
                            </button>
                            {isHost && (
                              <>
                                <button
                                  type="button"
                                  className="room-participant-action"
                                  aria-label={cohost
                                    ? `Remove ${user.username} as co-host`
                                    : `Make ${user.username} a co-host`}
                                  disabled={!connected}
                                  onClick={() => handleCohost(user, !cohost)}
                                >
                                  {cohost ? 'Remove co-host' : 'Make co-host'}
                                </button>
                                <button
                                  type="button"
                                  className="room-participant-action"
                                  aria-label={`Kick ${user.username}`}
                                  disabled={!connected}
                                  onClick={() => handleRemove(user, false)}
                                >
                                  Kick
                                </button>
                                <button
                                  type="button"
                                  className="room-participant-action room-participant-danger"
                                  aria-label={`Ban ${user.username}`}
                                  disabled={!connected}
                                  onClick={() => handleRemove(user, true)}
                                >
                                  Ban
                                </button>
                              </>
                            )}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>

              {isParticipant && (
                <section className="room-panel room-queue-panel" aria-label="Room queue">
                  <h2>Room queue</h2>
                  {queue.length === 0 ? (
                    <p>No songs queued yet.</p>
                  ) : (
                    <ol className="room-queue">
                      {queue.map((item, index) => (
                        <li key={item.id} className="room-queue-item">
                          <span className="room-queue-number" aria-hidden="true">{index + 1}</span>
                          <span className="room-queue-text">
                            <strong><RoomSongLink song={item.song} /></strong>
                            {item.requested_by && (
                              <small>
                                added by <RoomUserLink user={item.requested_by} userId={userId} />
                              </small>
                            )}
                          </span>
                          {controlsMusic && (
                            <span className="room-queue-move">
                              {queue.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    className="room-queue-move-button"
                                    aria-label={`Move ${item.song.title} up`}
                                    disabled={index === 0 || socketStatus !== 'connected'}
                                    onClick={() => moveInQueue(item.id, index - 1)}
                                  >
                                    <Icon name="arrow" className="room-queue-arrow-up" />
                                  </button>
                                  <button
                                    type="button"
                                    className="room-queue-move-button"
                                    aria-label={`Move ${item.song.title} down`}
                                    disabled={index === queue.length - 1 || socketStatus !== 'connected'}
                                    onClick={() => moveInQueue(item.id, index + 1)}
                                  >
                                    <Icon name="arrow" className="room-queue-arrow-down" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                className="room-queue-move-button room-queue-remove"
                                aria-label={`Remove ${item.song.title} from the queue`}
                                disabled={socketStatus !== 'connected'}
                                onClick={() => removeFromQueue(item.id)}
                              >
                                <Icon name="close" />
                              </button>
                            </span>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              )}

              {isParticipant && (
                <SongRequestsPanel
                  compact
                  messages={mergeMessages(
                    messages.filter(
                      (message) => message.kind === 'request'
                        && message.request_status !== 'pending',
                    ),
                    songRequestMessages,
                  )}
                  isHost={controlsMusic}
                  connected={socketStatus === 'connected'}
                    searchSongs={searchRequestSongs}
                  onRequest={controlsMusic ? handleAddToQueue : handleRequestSong}
                  addsToQueue={controlsMusic}
                  onDecision={handleSongDecision}
                  />
              )}
            </aside>
          </div>
          )}
        </>
      )}
    </div>
  );
}


/** How many times a song is in the room queue. */
function countSong(queue: QueuedSong[], songId: number): number {
  return queue.filter((item) => item.song.id === songId).length;
}

/** Messages by id, oldest first, without duplicates. */
function mergeMessages(a: ChatMessage[], b: ChatMessage[]): ChatMessage[] {
  const byId = new Map<number, ChatMessage>();
  for (const message of [...a, ...b]) byId.set(message.id, message);
  return [...byId.values()].sort((x, y) => x.id - y.id);
}
