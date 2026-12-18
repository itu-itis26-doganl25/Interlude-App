// Owner: B (Lara Doğan). Room UI integration (WBS-9.2).

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { roomsApi } from './api';
import { CreateRoomDialog } from './CreateRoomDialog';
import type { RoomListResponse } from './api';

export function RoomListPage() {
  const [rooms, setRooms] = useState<RoomListResponse | null>(null);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [creating, setCreating] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const closeDialog = useCallback(() => {
    setCreating(false);
    openerRef.current?.focus(); // back to "New room"
  }, []);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError('');

    roomsApi.list(page, search)
      .then((response) => {
        if (active) setRooms(response);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load rooms.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, reload, search]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
    setReload((value) => value + 1);
  }

  function clearSearch() {
    setSearchInput('');
    setSearch('');
    setPage(1);
  }

  return (
    <div className="page-container room-list-page">
      <header className="room-list-header">
        <div>
          <div className="page-eyebrow">
            <span className="eyebrow-line" /> TOGETHER
          </div>

          <h1 className="page-heading">Listening rooms</h1>
          <p className="page-lede">
            Join a room to hear the host's queue in sync, with the chat running beside it.
          </p>
        </div>

        <button
          ref={openerRef}
          type="button"
          className="round-button round-button-primary round-button-tip-end"
          onClick={() => setCreating(true)}
          aria-label="New room"
          data-tooltip="New room"
        >
          <Icon name="plus" />
        </button>
      </header>

      {creating && <CreateRoomDialog onClose={closeDialog} />}

      <section aria-labelledby="active-rooms-title">
        <div className="section-heading">
          <div>
            <span className="section-overline">LISTEN TOGETHER</span>
            <h2 id="active-rooms-title">Active rooms</h2>
          </div>

          <button
            className="round-button round-button-tip-end"
            type="button"
            disabled={loading}
            onClick={() => setReload((value) => value + 1)}
            aria-label="Refresh rooms"
            data-tooltip="Refresh rooms"
          >
            <Icon name="refresh" />
          </button>
        </div>

        <form className="room-search-form" onSubmit={handleSearch}>
          <input
            type="search"
            aria-label="Search rooms"
            placeholder="Search public rooms"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
          <button className="playlist-button playlist-button-primary" type="submit">
            Search
          </button>

          {(search || searchInput) && (
            <button
              className="playlist-button"
              type="button"
              onClick={clearSearch}
            >
              Clear
            </button>
          )}
        </form>

        {loading && <p role="status">Loading rooms...</p>}

        {!loading && error && (
          <div role="alert">
            <p>{error}</p>
            <button
              className="playlist-button"
              onClick={() => setReload((value) => value + 1)}
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && rooms && (
          <>
            {rooms.results.length === 0 ? (
              <p>
                {search
                  ? 'No public rooms match your search.'
                  : 'No active rooms. Create one to get started.'}
              </p>
            ) : (
              <div className="feature-grid">
                {rooms.results.map((room) => (
                  <article className="feature-tile" key={room.id}>
                    <span className="feature-icon feature-icon-peach">
                      <Icon name="rooms" />
                    </span>

                    <strong>{room.name}</strong>
                    {room.description && (
                      <p className="room-description">{room.description}</p>
                    )}
                    <p>Hosted by {room.host.username}</p>

                    <p>
                      {room.participant_count}/{room.capacity} participants
                    </p>

                    <p>
                      {room.current_song
                        ? `Now playing: ${room.current_song.title}`
                        : 'No track playing'}
                    </p>

                    <Link
                      className="feature-action"
                      to={links.room(String(room.id))}
                    >
                      View room
                      <Icon name="arrow" width="16" height="16" />
                    </Link>
                  </article>
                ))}
              </div>
            )}

            {(rooms.previous || rooms.next) && (
              <div className="room-pagination">
                <button
                  className="playlist-button"
                  disabled={!rooms.previous}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </button>

                <span>Page {page}</span>

                <button
                  className="playlist-button"
                  disabled={!rooms.next}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
