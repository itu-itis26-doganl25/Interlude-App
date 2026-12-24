// Owner: D (Kağan Temur). Friends' live listening page (WBS-10.3, FR-59):
// what the people you follow are playing, and a Join button when they are in
// a public room. Friends who are not listening, or hide it, are left out.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { Avatar } from '../profiles/Avatar';
import { profileLink } from '../profiles/profileLink';
import { friendsApi } from './api';
import type { Friend, NowPlaying } from './api';

const REFRESH_MS = 30_000;

type Listening = Friend & { now_playing: NowPlaying };

function isListening(friend: Friend): friend is Listening {
  return Boolean(friend.now_playing);
}

export function FriendsListeningPage() {
  const [friends, setFriends] = useState<Listening[]>([]);
  // How many pages are shown; a ref so the timer always reloads all of them.
  const pages = useRef(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  /** Reload every page shown so far, so a refresh keeps "Show more" results. */
  const load = useCallback(async (upTo: number) => {
    setError('');
    try {
      const all: Listening[] = [];
      let more = false;
      for (let page = 1; page <= upTo; page += 1) {
        const data = await friendsApi.list(page);
        all.push(...data.results.filter(isListening));
        more = data.next !== null;
        if (!more) break;
      }
      setFriends(all);
      setHasMore(more);
    } catch {
      setError('Could not load your friends. Try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(pages.current);
    const timer = window.setInterval(() => void load(pages.current), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  async function showMore() {
    setLoadingMore(true);
    try {
      const data = await friendsApi.list(pages.current + 1);
      setFriends((current) => [...current, ...data.results.filter(isListening)]);
      setHasMore(data.next !== null);
      pages.current += 1;
    } catch {
      setError('Could not load more friends. Try again.');
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="page-container friends-page">
      <div className="friends-header">
        <div>
          <h1 className="page-heading">Friends listening now</h1>
          <p className="page-lede">See what the people you follow are playing and join their rooms.</p>
        </div>
        <button
          type="button"
          className="round-button"
          aria-label="Refresh"
          data-tooltip="Refresh"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            void load(pages.current);
          }}
        >
          <Icon name="refresh" />
        </button>
      </div>

      {error && (
        <div role="alert" className="friends-error">
          <p>{error}</p>
          <button
            type="button"
            className="playlist-button"
            onClick={() => {
              setLoading(true);
              void load(pages.current);
            }}
          >
            Try again
          </button>
        </div>
      )}

      {loading && friends.length === 0 && !error ? (
        <p className="friends-muted">Loading...</p>
      ) : !error && friends.length === 0 ? (
        <p className="friends-muted">None of your friends are listening right now.</p>
      ) : friends.length > 0 && (
        <ul className="friends-list" aria-label="Friends listening now">
          {friends.map((friend) => (
            <FriendRow key={friend.id} friend={friend} />
          ))}
        </ul>
      )}

      {hasMore && (
        <button
          type="button"
          className="playlist-button friends-more"
          disabled={loadingMore}
          onClick={() => void showMore()}
        >
          {loadingMore ? 'Loading...' : 'Show more'}
        </button>
      )}
    </div>
  );
}

function FriendRow({ friend }: { friend: Listening }) {
  const { song, room } = friend.now_playing;
  return (
    <li className="friends-row">
      <Avatar person={friend} />
      <div className="friends-row-body">
        <Link to={profileLink(friend)} className="friends-row-name">
          <strong>{friend.display_name || friend.username}</strong>
          <small>@{friend.username}</small>
        </Link>
        <p className="friends-row-song">
          <Icon name="headphones" aria-hidden="true" />
          <Link className="friends-row-link" to={links.track(String(song.id))} title={song.title}>
            {song.title}
          </Link>
          <Link className="friends-row-link friends-row-artist" to={links.musician(String(song.artist.id))}>
            {song.artist.display_name || song.artist.username}
          </Link>
        </p>
        <p className="friends-row-room">
          {room === null
            ? 'Listening alone'
            : room.visibility === 'private'
              ? 'In a private room'
              : `In ${room.name}`}
        </p>
      </div>
      {room?.visibility === 'public' && (
        <Link
          to={links.room(String(room.id))}
          className="playlist-button playlist-button-primary"
          aria-label={`Join ${room.name}`}
        >
          Join
        </Link>
      )}
    </li>
  );
}
