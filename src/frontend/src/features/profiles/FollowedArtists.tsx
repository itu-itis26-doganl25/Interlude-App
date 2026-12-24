// "Followed artists" on a listener's profile: the newest five, and all of them in a pop-up.

import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSession } from '../../auth/SessionContext';
import { allPages, MAX_PAGE_SIZE } from '../../lib/api/allPages';
import { ErrorState, LoadingState } from '../catalogue/shared';
import { useLoad } from '../catalogue/useLoad';
import { DialogShell } from '../playlists/PlaylistDialogs';
import type { PersonCard } from './api';
import { FollowButton } from './FollowButton';
import { getFollowing } from './followApi';
import { PersonRow } from './PersonRow';

const SHOWN = 5;

type FollowChange = (following: boolean, followerCount?: number) => void;

export function FollowedArtists({ userId, isMe, artists, onFollowChange }: {
  userId: number;
  /** Whether this is the signed-in user's own profile. */
  isMe: boolean;
  /** The newest ones, as the profile has them (more than five when there are more). */
  artists: PersonCard[];
  onFollowChange: FollowChange;
}) {
  const [open, setOpen] = useState(false);
  // What the buttons did since the profile loaded, so the page and the pop-up agree.
  const [changed, setChanged] = useState<Record<number, boolean>>({});
  const close = useCallback(() => setOpen(false), []);

  if (artists.length === 0) return null;

  const followButton = (artist: PersonCard, where: string) => {
    const following = changed[artist.id] ?? artist.is_following;
    return (
      <FollowButton
        key={`${where}-${artist.id}-${open}`}
        userId={artist.id}
        name={artist.display_name || artist.username}
        following={following}
        onChange={(next, count) => {
          setChanged((current) => ({ ...current, [artist.id]: next }));
          onFollowChange(next, count);
        }}
      />
    );
  };

  return (
    <section className="profile-section" aria-labelledby="artists-title">
      <div className="profile-section-head">
        <h2 id="artists-title">Followed artists</h2>
        {artists.length > SHOWN && (
          <button type="button" className="profile-more" aria-haspopup="dialog"
            aria-label="More followed artists" onClick={() => setOpen(true)}>More</button>
        )}
      </div>
      <ul className="person-list">
        {artists.slice(0, SHOWN).map((artist) => (
          // Buttons only on my own page: elsewhere one of these artists could be me.
          <PersonRow key={artist.id} person={artist} action={isMe && followButton(artist, 'page')} />
        ))}
      </ul>
      {open && createPortal(
        <DialogShell title="Followed artists" titleId="followed-artists-title" onClose={close}>
          <AllFollowedArtists userId={userId} button={(artist) => followButton(artist, 'all')} />
        </DialogShell>,
        document.body,
      )}
    </section>
  );
}

function AllFollowedArtists({ userId, button }: {
  userId: number;
  button: (artist: PersonCard) => ReactNode;
}) {
  const { session } = useSession();
  const myId = session.status === 'authenticated' ? session.userId : null;
  const [state, retry] = useLoad(async () => {
    const people = await allPages((page) => getFollowing(String(userId), page, MAX_PAGE_SIZE));
    return people.filter((person) => person.role === 'musician');
  }, String(userId));

  if (state.status === 'loading') return <LoadingState label="Loading artists…" />;
  if (state.status === 'error') {
    return <ErrorState message="The artists could not be loaded." onRetry={retry} />;
  }
  return (
    <ul className="person-list profile-dialog-list" aria-label="All followed artists">
      {state.data.map((artist) => (
        <PersonRow key={artist.id} person={artist}
          action={String(artist.id) !== myId && button(artist)} />
      ))}
    </ul>
  );
}
