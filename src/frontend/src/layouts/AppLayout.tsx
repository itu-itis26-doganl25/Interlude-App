// Owner: B (Lara Doğan). Shared application layout (WBS-1.5).

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { Brand } from '../components/Brand';
import { Icon } from '../components/Icon';
import { Navigation } from '../components/Navigation';
import { SidebarAccount } from '../components/SidebarAccount';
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
  const mainRef = useRef<HTMLElement>(null);
  const { pathname, key } = useLocation();
  const navigationType = useNavigationType();
  const scrollPositions = useRef(new Map<string, number>());
  const previousPath = useRef(pathname);

  // The mobile layout has its own scroll container. Start new pages at the top,
  // but restore the previous position on Back/Forward and preserve query filters.
  useLayoutEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    if (navigationType === 'POP') main.scrollTop = scrollPositions.current.get(key) ?? 0;
    else if (previousPath.current !== pathname) main.scrollTop = 0;
    previousPath.current = pathname;
    const remember = () => { scrollPositions.current.set(key, main.scrollTop); };
    main.addEventListener('scroll', remember, { passive: true });
    return () => main.removeEventListener('scroll', remember);
  }, [key, pathname, navigationType]);
  // Search as you type (WBS-7.2, owner A); Enter still searches straight away.
  const searchBox = useSearchBox(() => setMobileNavOpen(false));

  return (
    <div className="app-shell">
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
        <SidebarAccount />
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
        <main ref={mainRef} id="main-content" className="main-content" tabIndex={-1}>
          <Outlet />
        </main>
        <PlayerBar />
        {/* Room audio carries on while you browse (WBS-11.2). */}
        <RoomListening />
      </div>
    </div>
  );
}
