// Owner: B (Lara Doğan). Room UI integration (WBS-9.2).

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { roomsApi } from './api';
import type { RoomListResponse } from './api';

export function RoomListPage() {
  const navigate = useNavigate();

  const [rooms, setRooms] = useState<RoomListResponse | null>(null);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError('');

    roomsApi.list(page)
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
  }, [page, reload]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const roomName = name.trim();

    if (!roomName || creating) return;

    setCreating(true);
    setCreateError('');

    try {
      const room = await roomsApi.create(roomName);
      navigate(links.room(String(room.id)));
    } catch (err: unknown) {
      setCreateError(
        err instanceof Error
          ? err.message
          : 'Unable to create room.',
      );
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="page-container room-list-page">
      <div className="page-eyebrow">
        <span className="eyebrow-line" /> TOGETHER
      </div>

      <h1 className="page-heading">Listening rooms</h1>
      <p className="page-lede">
        Find a shared space to listen and connect through music.
      </p>

      <section aria-labelledby="create-room-title">
        <div className="section-heading">
          <h2 id="create-room-title">Create a room</h2>
        </div>

        <form
          className="room-create-form"
          onSubmit={handleCreate}
        >
          <input
            aria-label="Room name"
            placeholder="Enter room name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            disabled={creating}
          />

          <button
            className="button button-primary"
            type="submit"
            disabled={creating || !name.trim()}
          >
            {creating ? 'Creating...' : 'Create room'}
          </button>
        </form>

        {createError && <p role="alert">{createError}</p>}
      </section>

      <section aria-labelledby="active-rooms-title">
        <div className="section-heading">
          <div>
            <span className="section-overline">LISTEN TOGETHER</span>
            <h2 id="active-rooms-title">Active rooms</h2>
          </div>

          <button
            className="button button-ghost"
            type="button"
            disabled={loading}
            onClick={() => setReload((value) => value + 1)}
          >
            Refresh
          </button>
        </div>

        {loading && <p role="status">Loading rooms...</p>}

        {!loading && error && (
          <div role="alert">
            <p>{error}</p>
            <button
              className="button button-ghost"
              onClick={() => setReload((value) => value + 1)}
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && rooms && (
          <>
            {rooms.results.length === 0 ? (
              <p>No active rooms. Create one to get started.</p>
            ) : (
              <div className="feature-grid">
                {rooms.results.map((room) => (
                  <article className="feature-tile" key={room.id}>
                    <span className="feature-icon feature-icon-peach">
                      <Icon name="rooms" />
                    </span>

                    <strong>{room.name}</strong>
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
                  className="button button-ghost"
                  disabled={!rooms.previous}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </button>

                <span>Page {page}</span>

                <button
                  className="button button-ghost"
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
