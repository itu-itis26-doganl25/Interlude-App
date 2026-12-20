// Owner: D (Kağan Temur). Room chat (WBS-10.2, FR-30), laid out like the
// mobile room screen: messages and the host's join requests in one list, a
// message box under it. State lives in RoomDetailPage (it owns the socket).
// Whispers (WBS-10.5, FR-61) are private lines between two participants.
// Any message can be answered: the reply shows the original quoted above it.
import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { CHAT_MAX_LENGTH } from './api';
import { RoomSongLink, RoomUserLink } from './RoomLinks';
import { LinkEmbed, LinkifiedText } from './chatText';
import type { ChatMessage, ChatReply, JoinRequest, RoomUser } from './api';

/** A message on its way: shown greyed until the server sends it back. */
export interface PendingChatMessage {
  clientId: string;
  text: string;
  /** Set for a whisper. */
  to?: RoomUser;
  /** The message it answers. */
  replyTo?: ChatReply;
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
  onSongDecision,
  avatars = {},
  replyTo = null,
  onReply = () => {},
  onCancelReply = () => {},
}: {
  /** The message the next one answers, shown above the box. */
  replyTo?: ChatReply | null;
  onReply?: (message: ChatMessage) => void;
  onCancelReply?: () => void;
  /** Pictures of people in the room by user id, for the chat avatars. */
  avatars?: Record<number, string | null | undefined>;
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
  /** Host only: approve or reject a song request from its chat card (WBS-9.6). */
  onSongDecision?: (requestId: number, decision: 'approve' | 'reject') => Promise<void>;
}) {
  const [decidingSong, setDecidingSong] = useState<number | null>(null);
  const [songError, setSongError] = useState<{ id: number; text: string } | null>(null);

  async function decideSong(requestId: number, decision: 'approve' | 'reject') {
    if (!onSongDecision || decidingSong !== null) return;
    setDecidingSong(requestId);
    setSongError(null);
    try {
      await onSongDecision(requestId, decision);
    } catch (error: unknown) {
      setSongError({
        id: requestId,
        text: error instanceof Error ? error.message : 'Unable to update the song request.',
      });
    } finally {
      setDecidingSong(null);
    }
  }

  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Choosing Reply puts you straight in the message box.
  const replyId = replyTo?.id;
  useEffect(() => {
    if (replyId !== undefined) inputRef.current?.focus();
  }, [replyId]);

  /** Click a quote: scroll to the message it answers and flash it, if it is loaded. */
  function showOriginal(id: number) {
    const target = logRef.current?.querySelector<HTMLElement>(`[data-message-id="${id}"]`);
    if (!target) return;
    target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    target.classList.remove('room-chat-flash');
    void target.offsetWidth; // restart the animation when clicked twice
    target.classList.add('room-chat-flash');
  }
  // True while the list is scrolled to its newest message.
  const atBottomRef = useRef(true);
  const sentCountRef = useRef(pending.length);
  const filledRef = useRef(false);
  const lastTopRef = useRef(0);
  // Scrolled up away from the newest message: offer a way back down, and
  // count what arrived meanwhile.
  const [away, setAway] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const seenNewestRef = useRef('');

  const items: Item[] = [
    ...messages.map((message) => ({ key: `m${message.id}`, at: message.created_at, message })),
    ...joinRequests.map((request) => ({ key: `j${request.id}`, at: request.created_at, request })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const newest = items.length ? items[items.length - 1].key : '';

  // Only messages that arrive while you watch slide in: not the ones already
  // there when the chat first fills (the snapshot), nor older pages you load.
  const newestAt = items.length ? items[items.length - 1].at : null;
  const [shownFrom, setShownFrom] = useState<string | null>(null);
  if (shownFrom === null && newestAt !== null) setShownFrom(newestAt);
  const fresh = (at: string) => shownFrom !== null && at > shownFrom;

  const hasList = items.length > 0 || pending.length > 0;
  // Stay pinned to the newest message when the list grows after we scrolled
  // (a sent message replaced by the server's copy, wrapped text, the enter
  // animation), as long as you have not scrolled up yourself.
  useEffect(() => {
    const log = logRef.current;
    const list = log?.querySelector('ol');
    if (!log || !list || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (atBottomRef.current) log.scrollTop = log.scrollHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasList]);

  // Follow new messages, like a chat app: scroll only the message list (not
  // the page), and only if you were already at the bottom or just sent one, so
  // reading older messages is not interrupted.
  useEffect(() => {
    const log = logRef.current;
    const sent = pending.length > sentCountRef.current;
    sentCountRef.current = pending.length;
    const arrived = newest !== seenNewestRef.current;
    seenNewestRef.current = newest;
    if (!log) return;
    if (!(atBottomRef.current || sent)) {
      if (arrived) setUnseen((count) => count + 1);
      return;
    }
    // Jump straight to the end when the chat first fills; glide after that.
    const first = !filledRef.current;
    if (first) log.style.scrollBehavior = 'auto';
    log.scrollTop = log.scrollHeight;
    if (first) log.style.scrollBehavior = '';
    if (newest) filledRef.current = true;
    atBottomRef.current = true;
    setAway(false);
    setUnseen(0);
  }, [newest, pending.length]);

  function jumpToLatest() {
    const log = logRef.current;
    if (!log) return;
    log.scrollTop = log.scrollHeight;
    atBottomRef.current = true;
    setAway(false);
    setUnseen(0);
  }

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

      <div
        ref={logRef}
        role="log"
        aria-label="Room chat"
        className="room-chat-log"
        onScroll={(event) => {
          // Only scrolling up yourself stops the chat from following new
          // messages; the smooth scroll down to them passes through
          // positions above the bottom and must not count.
          const log = event.currentTarget;
          if (log.scrollHeight - log.scrollTop - log.clientHeight < 40) {
            atBottomRef.current = true;
            setAway(false);
            setUnseen(0);
          } else if (log.scrollTop < lastTopRef.current) {
            atBottomRef.current = false;
            setAway(true);
          }
          lastTopRef.current = log.scrollTop;
        }}
      >
        {items.length === 0 && pending.length === 0 ? (
          <p className="room-chat-empty">No messages yet. Say hi!</p>
        ) : (
          <ol>
            {items.map((item, index) => ('request' in item ? (
              <li
                key={item.key}
                className={`room-chat-card${fresh(item.at) ? ' room-chat-new' : ''}`}
              >
                <span>
                  <strong><RoomUserLink user={item.request.user} userId={userId} /></strong> wants to join
                </span>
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
                avatars={avatars}
                grouped={sameSender(items[index - 1], item)}
                groupEnd={!sameSender(item, items[index + 1])}
                onReply={onReply}
                onShowOriginal={showOriginal}
                fresh={fresh(item.at)}
                songDecision={onSongDecision && {
                  disabled: !connected || decidingSong !== null,
                  busy: decidingSong === item.message.id,
                  error: songError?.id === item.message.id ? songError.text : '',
                  onDecide: (decision) => void decideSong(item.message.id, decision),
                }}
              />
            )))}
            {pending.map((message, index) => {
              // What came just before: the previous unsent line, or your last sent whisper.
              const last = items[items.length - 1];
              const lastSent = last && 'message' in last && last.message.kind === 'whisper'
                && String(last.message.author?.id) === userId
                ? { to: last.message.recipient } : null;
              const grouped = continuesWhisper(message.to, index > 0 ? pending[index - 1] : lastSent);
              return (
                <li
                  key={message.clientId}
                  className={`room-chat-message room-chat-own room-chat-pending room-chat-new${
                    message.to ? ' room-chat-whisper' : ''}${grouped ? ' room-chat-grouped' : ''}`}
                >
                  <strong className={grouped ? 'room-chat-sr-name' : undefined}>
                    {message.to ? `You whisper to ${message.to.username}` : 'You'}
                  </strong>
                  {message.replyTo && <ReplyQuote reply={message.replyTo} userId={userId} />}
                  <span>{message.text}</span>
                </li>
              );
            })}
          </ol>
        )}

        {away && (
          <div className="room-chat-jump">
            <button
              type="button"
              className={`room-chat-jump-button${unseen > 0 ? ' room-chat-jump-unseen' : ''}`}
              aria-label={unseen > 0 ? `${unseen} new ${unseen === 1 ? 'message' : 'messages'}, go to the latest` : 'Go to the latest message'}
              onClick={jumpToLatest}
            >
              {unseen > 0 && <span>{unseen === 1 ? '1 new message' : `${unseen} new messages`}</span>}
              <Icon name="arrow" className="room-chat-jump-arrow" />
            </button>
          </div>
        )}
      </div>

      {notice && (
        <p role="status" aria-label="Chat notice" className="room-chat-notice">{notice}</p>
      )}

      {replyTo && (
        <div className="room-chat-reply-bar">
          <Icon name="reply" className="room-chat-reply-bar-icon" />
          <span className="room-chat-reply-bar-text">
            <strong>Replying to {quoteAuthor(replyTo, userId)}</strong>
            <span>{quoteText(replyTo)}</span>
          </span>
          <button
            type="button"
            className="room-chat-whisper-stop"
            aria-label="Cancel reply"
            onClick={onCancelReply}
          >
            ×
          </button>
        </div>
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
          ref={inputRef}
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
            // Escape drops the reply first, then the whisper.
            if (event.key === 'Escape') {
              if (replyTo) onCancelReply();
              else if (whisperTo) onStopWhisper();
            }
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

/** Plain messages from the same person, less than 5 minutes apart, merge into one group. */
const GROUP_GAP_MS = 5 * 60 * 1000;
function sameSender(a: Item | undefined, b: Item | undefined): boolean {
  if (!a || !b || !('message' in a) || !('message' in b)) return false;
  const [first, second] = [a.message, b.message];
  // Text runs group, and so do whispers between the same two people.
  const sameKind = (first.kind === 'text' && second.kind === 'text')
    || (first.kind === 'whisper' && second.kind === 'whisper'
      && first.recipient?.id === second.recipient?.id);
  return sameKind
    && !!first.author && first.author.id === second.author?.id
    && Math.abs(Date.parse(second.created_at) - Date.parse(first.created_at)) < GROUP_GAP_MS;
}

/** A message still being sent continues the whisper before it (same person, same recipient). */
function continuesWhisper(to: RoomUser | undefined, before: { to?: RoomUser | null } | null): boolean {
  return !!to && !!before?.to && before.to.id === to.id;
}

function quoteAuthor(reply: ChatReply, userId: string | null): string {
  if (!reply.author) return 'a message';
  return String(reply.author.id) === userId ? 'yourself' : reply.author.username;
}

function quoteText(reply: ChatReply): string {
  if (reply.kind === 'request') return `Requested ${reply.song?.title ?? 'a song'}`;
  return reply.text;
}

/** The message a reply answers, small above it; click to go to the original. */
function ReplyQuote({
  reply, userId, onShow,
}: { reply: ChatReply; userId: string | null; onShow?: (id: number) => void }) {
  const who = !reply.author ? 'Someone'
    : String(reply.author.id) === userId ? 'You' : reply.author.username;
  return (
    <button
      type="button"
      className="room-chat-quote"
      aria-label={`In reply to ${who}: ${quoteText(reply)}`}
      onClick={() => onShow?.(reply.id)}
    >
      <strong>{who}</strong>
      <span>{quoteText(reply)}</span>
    </button>
  );
}

/** Shows on hover (and to the keyboard) beside a message. */
function ReplyButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="room-chat-reply-button" aria-label={label} title="Reply" onClick={onClick}>
      <Icon name="reply" />
    </button>
  );
}

/** Picture, or the first letter on a gradient. Decoration: the name is in the message. */
function ChatAvatar({ user, src }: { user: RoomUser; src?: string | null }) {
  return (
    <span
      className={`room-chat-avatar room-chat-avatar-${user.id % 5}`}
      data-initial={(user.display_name || user.username).slice(0, 1).toUpperCase()}
      aria-hidden="true"
    >
      {src && <img src={src} alt="" loading="lazy" />}
    </span>
  );
}

function MessageItem({
  message,
  userId,
  avatars = {},
  grouped = false,
  groupEnd = true,
  onReply,
  onShowOriginal,
  songDecision,
  fresh = false,
}: {
  message: ChatMessage;
  userId: string | null;
  avatars?: Record<number, string | null | undefined>;
  /** Follows a message by the same person: no name or picture of its own. */
  grouped?: boolean;
  /** The last of its group: carries the picture. */
  groupEnd?: boolean;
  onReply: (message: ChatMessage) => void;
  onShowOriginal: (id: number) => void;
  /** Arrived while you were watching: slides in. */
  fresh?: boolean;
  /** Given to the host: Approve / Reject on pending song requests. */
  songDecision?: {
    disabled: boolean;
    busy: boolean;
    error: string;
    onDecide: (decision: 'approve' | 'reject') => void;
  };
}) {
  if (message.kind === 'system' || !message.author) {
    return <li className={`room-chat-system${fresh ? ' room-chat-new' : ''}`}>{message.text}</li>;
  }
  const own = String(message.author.id) === userId;
  // Your own message already slid in while it was being sent.
  const enter = fresh && !own ? ' room-chat-new' : '';
  const name = own ? 'You' : message.author.username;
  const replyLabel = own ? 'Reply to your message' : `Reply to ${message.author.username}`;
  const reply = <ReplyButton label={replyLabel} onClick={() => onReply(message)} />;
  const quote = message.reply_to
    ? <ReplyQuote reply={message.reply_to} userId={userId} onShow={onShowOriginal} />
    : null;

  if (message.kind === 'whisper') {
    const recipient = message.recipient;
    const label = own
      ? <>You whisper to {recipient ? <RoomUserLink user={recipient} userId={userId} /> : 'someone'}</>
      : <><RoomUserLink user={message.author} userId={userId} /> whispers to you</>;
    return (
      <li
        data-message-id={message.id}
        className={`room-chat-message room-chat-whisper${own ? ' room-chat-own' : ''}${
          grouped ? ' room-chat-grouped' : ''}${enter}`}
      >
        {/* Later lines of a run keep the label for screen readers only. */}
        <strong className={grouped ? 'room-chat-sr-name' : undefined}>{label}</strong>
        {quote}
        <div className="room-chat-line">
          <span className="room-chat-whisper-text">{message.text}</span>
          {reply}
        </div>
      </li>
    );
  }

  if (message.kind === 'request') {
    return (
      <li data-message-id={message.id} className={`room-chat-message room-chat-request${enter}`}>
        {reply}
        <strong>
          {own ? name : <RoomUserLink user={message.author} userId={userId} />} requested
        </strong>
        <span className="room-chat-song">
          {message.song ? <RoomSongLink song={message.song} /> : 'A song'}
        </span>
        <small>{songDecision?.busy ? 'Updating...' : REQUEST_STATUS[message.request_status ?? 'pending']}</small>
        {songDecision && message.request_status === 'pending' && (
          <span className="room-chat-card-actions">
            <button
              type="button"
              className="playlist-button playlist-button-primary"
              aria-label={`Approve ${message.song?.title ?? 'song request'}`}
              disabled={songDecision.disabled}
              onClick={() => songDecision.onDecide('approve')}
            >
              Approve
            </button>
            <button
              type="button"
              className="playlist-button playlist-danger"
              aria-label={`Reject ${message.song?.title ?? 'song request'}`}
              disabled={songDecision.disabled}
              onClick={() => songDecision.onDecide('reject')}
            >
              Reject
            </button>
          </span>
        )}
        {songDecision?.error && (
          <small className="room-chat-notice" role="alert">{songDecision.error}</small>
        )}
      </li>
    );
  }

  return (
    <li
      data-message-id={message.id}
      className={`room-chat-message room-chat-bubble${own ? ' room-chat-own' : ''}${
        grouped ? ' room-chat-grouped' : ''}${groupEnd ? ' room-chat-group-end' : ''}${
        quote ? ' room-chat-has-quote' : ''}${enter}`}
    >
      {groupEnd ? <ChatAvatar user={message.author} src={avatars[message.author.id] ?? message.author.avatar_url} /> : <span className="room-chat-avatar-gap" aria-hidden="true" />}
      <div className="room-chat-bubble-body">
        {/* Grouped messages keep the name for screen readers only. */}
        <strong className={grouped ? 'room-chat-sr-name' : undefined}>
          {own ? name : <RoomUserLink user={message.author} userId={userId} />}
        </strong>
        {quote}
        <span><LinkifiedText text={message.text} /></span>
        <LinkEmbed text={message.text} />
      </div>
      {reply}
    </li>
  );
}
