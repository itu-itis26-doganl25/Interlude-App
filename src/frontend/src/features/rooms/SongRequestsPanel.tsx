// Owner: B (Lara Doğan). Song Requests UI (WBS-9.7).

import { useState } from 'react';
import type { FormEvent } from 'react';
import type { ChatMessage, RoomSong } from './api';

interface SongRequestsPanelProps {
  compact?: boolean;
  messages: ChatMessage[];
  isHost: boolean;
  connected: boolean;
  searchSongs?: (query: string) => Promise<RoomSong[]>;
  onRequest?: (song: RoomSong) => Promise<void>;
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
  onDecision,
  compact = false,
}: SongRequestsPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [songs, setSongs] = useState<RoomSong[]>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const requests = messages.filter(
    (message) => message.kind === 'request',
  );

  const pendingCount = requests.filter(
    (message) => message.request_status === 'pending',
  ).length;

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

    try {
      await onRequest(song);
      setExpanded(false);
      setQuery('');
      setSongs([]);
      setSearched(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to request this song.');
    } finally {
      setBusy(false);
    }
  }

  async function decide(
    requestId: number,
    decision: 'approve' | 'reject',
  ) {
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

  if (compact && !expanded) {
    return (
      <button
        type="button"
        className="playlist-button playlist-button-primary room-song-request-toggle"
        aria-expanded={false}
        disabled={busy}
        onClick={() => setExpanded(true)}
      >
        {searchSongs && !onRequest ? 'Browse songs' : 'Request a song'}
        {pendingCount > 0 ? ` (${pendingCount})` : ''}
      </button>
    );
  }

  return (
    <section className="room-panel" aria-label="Song requests">
      <div className="song-requests-header">
<h2>Song requests</h2>
<button
        type="button"
        className="playlist-button playlist-button-primary"
        disabled={compact ? busy : !connected || !searchSongs || busy}
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
      >
        {expanded
          ? 'Cancel'
          : searchSongs && !onRequest
            ? 'Browse songs'
            : 'Request a song'}
      </button>
</div>
{(!compact || pendingCount > 0) && (
<p>{pendingCount} pending in loaded messages</p>
)}

      {(!searchSongs || !onRequest) && (
        <p role="status">
          {compact ? 'Browsing only · Requests unavailable' : 'Song request submission is currently unavailable.'}
        </p>
      )}

      {!connected && (
        <p role="status">Room connection is unavailable.</p>
      )}

      {expanded && (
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

          {searched && songs.length === 0 && (
            <p>No songs found.</p>
          )}

          <ul className="room-participants">
            {songs.map((song) => (
              <li key={song.id}>
                <span>{song.title}</span>

                <button
                  type="button"
                  className="playlist-button"
                  disabled={busy || !connected || !onRequest}
                  aria-label={`Request ${song.title}`}
                  onClick={() => void requestSong(song)}
                >
                  Request
                </button>
              </li>
            ))}
          </ul>
        </form>
      )}

      {error && (
        <p className="room-error" role="alert">{error}</p>
      )}

      {busy && <p role="status">Processing...</p>}

      {requests.length === 0 ? (
        <p className="song-requests-empty">
          {compact
            ? 'No requests yet.'
            : 'No song requests in loaded messages.'}
        </p>
      ) : (
        <ul className="room-participants">
          {requests.map((request) => (
            <li key={request.id}>
              <div>
                <strong>
                  {request.song?.title ?? 'Unavailable song'}
                </strong>

                <p>
                  Requested by {request.author?.username ?? 'Unknown user'}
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
                <div className="room-actions">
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
      )}
    </section>
  );
}
