// Owner: D (Kağan Temur). Room chat (WBS-10.2, FR-30), laid out like the
// mobile room screen: messages and the host's join requests in one list, a
// message box under it. State lives in RoomDetailPage (it owns the socket).
// Whispers (WBS-10.5, FR-61) are private lines between two participants.
import type { FormEvent } from 'react';
import { useEffect, useRef } from 'react';
import { CHAT_MAX_LENGTH } from './api';
import type { ChatMessage, JoinRequest, RoomUser } from './api';

/** A message on its way: shown greyed until the server sends it back. */
export interface PendingChatMessage {
  clientId: string;
  text: string;
  /** Set for a whisper. */
  to?: RoomUser;
}

type Item =
  | { key: string; at: string; message: ChatMessage }
  | { key: string; at: string; request: JoinRequest };

const REQUEST_STATUS: Record<string, string> = {
  pending: 'Waiting for host',
  queued: 'Added to queue',
  rejected: 'Declined',
};

export function RoomChat({
  messages,
  pending,
  joinRequests,
  userId,
  connected,
  draft,
  notice,
  canLoadEarlier,
  loadingEarlier,
  canApprove,
  deciding,
  onDraftChange,
  onSend,
  onLoadEarlier,
  onDecide,
  whisperTo = null,
  whisperLeft = false,
  onStopWhisper = () => {},
  onWhisper = () => {},
}: {
  messages: ChatMessage[];
  pending: PendingChatMessage[];
  /** Host only; shown as cards among the messages. */
  joinRequests: JoinRequest[];
  userId: string | null;
  connected: boolean;
  draft: string;
  notice: string;
  canLoadEarlier: boolean;
  loadingEarlier: boolean;
  canApprove: boolean;
  deciding: boolean;
  onDraftChange: (text: string) => void;
  onSend: () => void;
  onLoadEarlier: () => void;
  onDecide: (requestId: number, decision: 'approve' | 'decline') => void;
  /** Who the next message is whispered to; null sends to everyone. */
  whisperTo?: RoomUser | null;
  /** That person left: nothing is sent until the whisper is stopped. */
  whisperLeft?: boolean;
  onStopWhisper?: () => void;
  onWhisper?: (user: RoomUser) => void;
}) {
  const endRef = useRef<HTMLLIElement>(null);
  const items: Item[] = [
    ...messages.map((message) => ({ key: `m${message.id}`, at: message.created_at, message })),
    ...joinRequests.map((request) => ({ key: `j${request.id}`, at: request.created_at, request })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const newest = items.length ? items[items.length - 1].key : '';

  // Follow new messages, like a chat app.
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [newest, pending.length]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (connected && draft.trim()) onSend();
  }

  return (
    <section className="room-panel room-chat" aria-labelledby="room-chat-title">
      <h2 id="room-chat-title">Chat</h2>

      {canLoadEarlier && (
        <button
          type="button"
          className="playlist-button room-chat-earlier"
          disabled={loadingEarlier}
          onClick={onLoadEarlier}
        >
          {loadingEarlier ? 'Loading...' : 'Load earlier messages'}
        </button>
      )}

      <div role="log" aria-label="Room chat" className="room-chat-log">
        {items.length === 0 && pending.length === 0 ? (
          <p className="room-chat-empty">No messages yet. Say hi!</p>
        ) : (
          <ol>
            {items.map((item) => ('request' in item ? (
              <li key={item.key} className="room-chat-card">
                <span><strong>{item.request.user.username}</strong> wants to join</span>
                <span className="room-chat-card-actions">
                  <button
                    type="button"
                    className="playlist-button playlist-button-primary"
                    disabled={!connected || deciding || !canApprove}
                    onClick={() => onDecide(item.request.id, 'approve')}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="playlist-button playlist-danger"
                    disabled={!connected || deciding}
                    onClick={() => onDecide(item.request.id, 'decline')}
                  >
                    Decline
                  </button>
                </span>
              </li>
            ) : (
              <MessageItem
                key={item.key}
                message={item.message}
                userId={userId}
                onWhisper={onWhisper}
              />
            )))}
            {pending.map((message) => (
              <li
                key={message.clientId}
                className={`room-chat-message room-chat-own room-chat-pending${
                  message.to ? ' room-chat-whisper' : ''}`}
              >
                <strong>{message.to ? `You whisper to ${message.to.username}` : 'You'}</strong>
                <span>{message.text}</span>
              </li>
            ))}
            <li ref={endRef} aria-hidden="true" className="room-chat-end" />
          </ol>
        )}
      </div>

      {notice && (
        <p role="status" aria-label="Chat notice" className="room-chat-notice">{notice}</p>
      )}

      {whisperTo && (
        <div className={`room-chat-whisper-bar${whisperLeft ? ' room-chat-whisper-left' : ''}`}>
          <span>
            {whisperLeft
              ? `${whisperTo.username} left the room`
              : `Whispering to ${whisperTo.username}`}
          </span>
          <button
            type="button"
            className="room-chat-whisper-stop"
            aria-label="Stop whispering"
            onClick={onStopWhisper}
          >
            ×
          </button>
        </div>
      )}

      <form className="room-chat-form" onSubmit={submit}>
        <input
          aria-label="Message"
          placeholder={
            !connected ? 'Reconnecting...'
              : whisperTo ? `Whisper to ${whisperTo.username}...`
                : 'Say something...'
          }
          value={draft}
          maxLength={CHAT_MAX_LENGTH}
          disabled={!connected}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && whisperTo) onStopWhisper();
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              if (connected && draft.trim()) onSend();
            }
          }}
        />
        <button
          type="submit"
          className="playlist-button playlist-button-primary"
          disabled={!connected || !draft.trim()}
        >
          Send
        </button>
      </form>
    </section>
  );
}

function MessageItem({
  message,
  userId,
  onWhisper,
}: {
  message: ChatMessage;
  userId: string | null;
  onWhisper: (user: RoomUser) => void;
}) {
  if (message.kind === 'system' || !message.author) {
    return <li className="room-chat-system">{message.text}</li>;
  }
  const own = String(message.author.id) === userId;
  const name = own ? 'You' : message.author.username;

  if (message.kind === 'whisper') {
    const author = message.author;
    const label = own
      ? `You whisper to ${message.recipient?.username ?? 'someone'}`
      : `${author.username} whispers to you`;
    return (
      <li className={`room-chat-message room-chat-whisper${own ? ' room-chat-own' : ''}`}>
        <strong>{label}</strong>
        <span>{message.text}</span>
        {!own && (
          <button
            type="button"
            className="room-chat-reply"
            aria-label={`Reply to ${author.username}`}
            onClick={() => onWhisper(author)}
          >
            Reply
          </button>
        )}
      </li>
    );
  }

  if (message.kind === 'request') {
    return (
      <li className="room-chat-message room-chat-request">
        <strong>{`${name} requested`}</strong>
        <span className="room-chat-song">{message.song?.title ?? 'A song'}</span>
        <small>{REQUEST_STATUS[message.request_status ?? 'pending']}</small>
      </li>
    );
  }

  return (
    <li className={`room-chat-message${own ? ' room-chat-own' : ''}`}>
      <strong>{name}</strong>
      <span>{message.text}</span>
    </li>
  );
}
