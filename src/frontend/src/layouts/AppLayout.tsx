// Owner: B (Lara Doğan). Shared application layout (WBS-1.5).

import { useMemo, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Brand } from '../components/Brand';
import { Icon } from '../components/Icon';
import { Navigation } from '../components/Navigation';
import { SignOutButton } from '../features/auth/SignOutButton';
import { BackgroundEffect } from '../features/theme/BackgroundEffect';
import { PlayerBar } from '../components/PlayerBar';
import { useSearchBox } from '../features/catalogue/useSearchBox';

import { useSession } from '../auth/SessionContext';
import { PlayerProvider } from '../features/player/PlayerProvider';
import { RoomListening } from '../features/rooms/RoomListening';
import { resolveStream } from '../features/player/streaming';
import { createEventQueue } from '../lib/analytics/eventQueue';



export function AppLayout() {
  const { session } = useSession();

  const playerKey = session.status === 'authenticated'
    ? session.userId
    : session.status;

  const analyticsUserId =
    session.status === 'authenticated' &&
    session.userId !== 'preview-only'
      ? session.userId
      : null;

  const analytics = useMemo(
    () => analyticsUserId === null
      ? undefined
      : createEventQueue({ userId: analyticsUserId }),
    [analyticsUserId],
  );

  return (
    <PlayerProvider
      key={playerKey}
      resolveStream={resolveStream}
      analytics={analytics}
      userId={analyticsUserId ?? undefined}
    >
      <AppLayoutContent />
    </PlayerProvider>
  );
}

function AppLayoutContent() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Search as you type (WBS-7.2, owner A); Enter still searches straight away.
  const searchBox = useSearchBox(() => setMobileNavOpen(false));

  return (
    <div className="app-shell">
      {/* Optional animated background (Settings → Appearance). */}
      <BackgroundEffect />
      <a className="skip-link" href="#main-content">Skip to content</a>
      {mobileNavOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <aside className={`sidebar${mobileNavOpen ? ' sidebar-open' : ''}`}>
        <div className="sidebar-brand"><Brand /></div>
        <Navigation onNavigate={() => setMobileNavOpen(false)} />
        <div className="sidebar-bottom">
          <span className="sidebar-bottom-icon"><Icon name="headphones" /></span>
          <div>
            <strong>Better together.</strong>
            <p>Find your next favourite sound.</p>
          </div>
        </div>
        {/* The account sits at the very bottom of the sidebar. */}
        <SignOutButton />
      </aside>
      <div className="workspace">
        <header className="topbar">
          <button
            className="mobile-nav-toggle icon-button"
            type="button"
            aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <Icon name={mobileNavOpen ? 'close' : 'menu'} />
          </button>
          <form className="search-form" role="search" onSubmit={searchBox.onSubmit}>
            <Icon name="search" />
            <input
              aria-label="Search music"
              placeholder="Search for music, artists, albums..."
              value={searchBox.text}
              onChange={(event) => searchBox.onChange(event.target.value)}
            />
            <button className="search-submit" type="submit">Search</button>
          </form>
        </header>
        <main id="main-content" className="main-content" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="app-footer">Interlude <span aria-hidden="true">·</span> Built for listening together</footer>
        <PlayerBar />
        {/* Room audio carries on while you browse (WBS-11.2). */}
        <RoomListening />
      </div>
    </div>
  );
}
