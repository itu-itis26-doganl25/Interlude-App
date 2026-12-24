// Owner: B (Lara Doğan). Song Requests UI (WBS-9.7).

import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { ChatMessage, RoomSong } from './api';
import { DialogShell } from '../playlists/PlaylistDialogs';
import { RoomSongLink, RoomUserLink } from './RoomLinks';
import { SongRequestLibrary } from './SongRequestLibrary';

interface SongRequestsPanelProps {
  compact?: boolean;
  messages: ChatMessage[];
  isHost: boolean;
  connected: boolean;
  searchSongs?: (query: string) => Promise<RoomSong[]>;
  onRequest?: (song: RoomSong) => Promise<void>;
  /**
   * The host does not request songs: onRequest adds them straight to the
   * queue, and the buttons say so.
   */
  addsToQueue?: boolean;
  onDecision?: (
    requestId: number,
    decision: 'approve' | 'reject',
  ) => Promise<void>;
}

export function SongRequestsPanel({
  messages,
  isHost,
  connected,
  searchSongs,
  onRequest,
  addsToQueue = false,
  onDecision,
  compact = false,
}: SongRequestsPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [source, setSource] = useState<'search' | 'library'>('search');
  const [query, setQuery] = useState('');
  const [songs, setSongs] = useState<RoomSong[]>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const headingId = useId();

  const requests = messages.filter((message) => message.kind === 'request');
  const pending = requests.filter((message) => message.request_status === 'pending');
  const history = requests.filter((message) => message.request_status !== 'pending');
  const pendingCount = pending.length;
  const requestLabel = searchSongs && !onRequest
    ? 'Browse songs'
    : addsToQueue ? 'Requests' : 'Request a song';

  // The pop-up (compact mode) gives focus back to its button when it closes.
  useEffect(() => {
    if (!compact || !expanded) return;
    const trigger = triggerRef.current;
    return () => trigger?.focus();
  }, [compact, expanded]);

  function openPicker() {
    setSource('search');
    setError('');
    setAdded('');
    setExpanded(true);
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!connected || !searchSongs || !query.trim() || busy) return;

    setBusy(true);
    setError('');
    try {
      setSongs(await searchSongs(query.trim()));
      setSearched(true);
    } catch {
      setSongs([]);
      setSearched(false);
      setError('Unable to search songs.');
    } finally {
      setBusy(false);
    }
  }

  async function requestSong(song: RoomSong) {
    if (!connected || !onRequest || busy) return;

    setBusy(true);
    setError('');
    setAdded('');
    try {
      await onRequest(song);
      if (addsToQueue) {
        // The host often queues several songs: stay open on the same results.
        setAdded(`Added ${song.title} to the queue.`);
        return;
      }
      setExpanded(false);
      setSource('search');
      setQuery('');
      setSongs([]);
      setSearched(false);
    } catch (err: unknown) {
      setError(err instanceof Error
        ? err.message
        : addsToQueue ? 'Unable to add this song to the queue.' : 'Unable to request this song.');
    } finally {
      setBusy(false);
    }
  }

  async function decide(requestId: number, decision: 'approve' | 'reject') {
    if (!isHost || !connected || !onDecision || busy) return;

    setBusy(true);
    setError('');
    try {
      await onDecision(requestId, decision);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update the song request.');
    } finally {
      setBusy(false);
    }
  }

  function requestList(items: ChatMessage[]) {
    return (
      <ul className="room-participants song-requests-list">
        {items.map((request) => (
          <li key={request.id}>
            <div className="song-request-info">
              <strong>
                {request.song ? <RoomSongLink song={request.song} /> : 'Unavailable song'}
              </strong>
              <p>
                Requested by{' '}
                {request.author
                  ? <RoomUserLink user={request.author} userId={null} />
                  : 'Unknown user'}
              </p>
              <span className="room-label">
                {request.request_status === 'queued'
                  ? 'Queued'
                  : request.request_status === 'rejected'
                    ? 'Rejected'
                    : request.request_status === 'pending'
                      ? 'Pending'
                      : 'Unknown status'}
              </span>
            </div>

            {isHost && request.request_status === 'pending' && (
              <div className="room-actions song-request-actions">
                <button
                  type="button"
                  className="playlist-button playlist-button-primary"
                  disabled={busy || !connected || !onDecision}
                  onClick={() => void decide(request.id, 'approve')}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="playlist-button"
                  disabled={busy || !connected || !onDecision}
                  onClick={() => void decide(request.id, 'reject')}
                >
                  Reject
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    );
  }

  const content = (
    <section className="room-panel song-requests-content" aria-label="Song requests">
      {!compact && (
      <div className="song-requests-header">
        <h2 id={headingId}>Song requests</h2>
        <button
          type="button"
          className="playlist-button playlist-button-primary"
          disabled={compact ? busy : !connected || !searchSongs || busy}
          aria-expanded={expanded}
          onClick={() => { setAdded(''); setExpanded((current) => !current); }}
        >
          {expanded ? 'Cancel' : requestLabel}
        </button>
      </div>
      )}

      {!compact && <p>{pendingCount} pending in loaded messages</p>}

      {(!searchSongs || !onRequest) && (
        <p role="status">
          {compact ? 'Browsing only · Requests unavailable' : 'Song request submission is currently unavailable.'}
        </p>
      )}
      {!connected && <p role="status">Room connection is unavailable.</p>}

      <div className={compact ? 'song-requests-body' : undefined}>
        {expanded && (
          <div className="song-requests-picker">
            {compact && (
              <div className="song-request-tabs" aria-label="Choose songs from">
                <button
                  type="button"
                  aria-pressed={source === 'search'}
                  disabled={busy}
                  onClick={() => { setSource('search'); setError(''); }}
                >
                  Search songs
                </button>
                <button
                  type="button"
                  aria-pressed={source === 'library'}
                  disabled={busy}
                  onClick={() => { setSource('library'); setError(''); }}
                >
                  Your library
                </button>
              </div>
            )}

            {compact && source === 'library' ? (
              <SongRequestLibrary
                disabled={!connected || !onRequest || busy}
                onRequest={(song) => void requestSong(song)}
                addsToQueue={addsToQueue}
              />
            ) : (
              <form className="song-requests-search" onSubmit={search}>
                <label>
                  Search songs
                  <input
                    type="search"
                    value={query}
                    disabled={busy}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setSongs([]);
                      setSearched(false);
                      setError('');
                      setAdded('');
                    }}
                    placeholder="Search songs..."
                  />
                </label>
                <button
                  type="submit"
                  className="playlist-button"
                  disabled={busy || !connected || !searchSongs || !query.trim()}
                >
                  Search
                </button>
                {searched && songs.length === 0 && <p>No songs found.</p>}
                <ul className="room-participants song-picker-results">
                  {songs.map((song) => (
                    <li key={song.id}>
                      <span className="song-name" title={song.title}>{song.title}</span>
                      <button
                        type="button"
                        className="playlist-button"
                        disabled={busy || !connected || !onRequest}
                        aria-label={addsToQueue ? `Add ${song.title} to queue` : `Request ${song.title}`}
                        onClick={() => void requestSong(song)}
                      >
                        {addsToQueue ? 'Add' : 'Request'}
                      </button>
                    </li>
                  ))}
                </ul>
              </form>
            )}
          </div>
        )}

        <div className="song-request-activity">
          {compact && <h3>Requests &amp; history</h3>}
          {requests.length === 0 ? (
            <p className="song-requests-empty">
              {compact ? 'No requests yet.' : 'No song requests in loaded messages.'}
            </p>
          ) : compact ? (
            <>
              <h4>Pending requests ({pendingCount})</h4>
              {pending.length ? requestList(pending) : <p>No pending requests.</p>}
              <h4>History ({history.length})</h4>
              {history.length ? requestList([...history].reverse()) : <p>No decisions yet.</p>}
            </>
          ) : requestList(requests)}
        </div>
      </div>

      {error && <p className="room-error" role="alert">{error}</p>}
      {busy && <p role="status">Processing...</p>}
      {!busy && added && <p className="song-requests-added" role="status">{added}</p>}
    </section>
  );

  if (!compact) return content;

  return (
    <>
      <section className="room-panel room-song-requests-card" aria-label="Song request controls">
        <button
          ref={triggerRef}
          type="button"
          className="playlist-button playlist-button-primary room-song-request-toggle"
          aria-haspopup="dialog"
          aria-hidden={expanded}
          aria-expanded={expanded}
          disabled={busy || expanded}
          onClick={openPicker}
        >
          {requestLabel}{pendingCount > 0 ? ` (${pendingCount})` : ''}
        </button>
        <p>{pendingCount} pending · {history.length} decided</p>
      </section>
      {/* Same pop-up as "Create a playlist", on <body> so it covers the whole app. */}
      {expanded && createPortal(
        <DialogShell
          title="Song requests"
          titleId={headingId}
          onClose={() => {
            if (!busy) { setAdded(''); setExpanded(false); }
          }}
          wide
        >
          <div className="song-requests-popup">{content}</div>
        </DialogShell>,
        document.body,
      )}
    </>
  );
}
