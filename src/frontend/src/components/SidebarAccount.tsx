// The card at the foot of the sidebar: who is signed in and the sign-out button,
// with the small "Interlude · Built for listening together" line under it.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '../app/paths';
import { useSession } from '../auth/SessionContext';
import { Icon } from './Icon';

export function SidebarAccount() {
  const { session, logout } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const signedIn = session.status === 'authenticated';

  async function handleSignOut() {
    setSigningOut(true);
    try {
      // Clears the session; RequireSession then redirects protected pages to /login.
      await logout();
    } catch {
      // logout() already cleared the local session; the guard still redirects.
    }
  }

  const name = signedIn ? session.username : undefined;
  return (
    <div className="sidebar-bottom">
      {signedIn ? (
        <div className="sidebar-account">
          <span className="sidebar-account-avatar" aria-hidden="true">
            {name ? name.charAt(0).toUpperCase() : <Icon name="user" />}
          </span>
          <span className="sidebar-account-text">
            <span className="sidebar-account-label">Signed in as</span>
            <strong>{name ?? 'you'}</strong>
          </span>
          <button
            type="button"
            className="sidebar-account-out"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            aria-label={signingOut ? 'Signing out…' : 'Sign out'}
            title="Sign out"
          >
            <Icon name="leave" />
          </button>
        </div>
      ) : (
        <Link className="sidebar-account sidebar-account-in" to={paths.login}>
          <Icon name="user" />
          <span>Sign in</span>
        </Link>
      )}
      <p className="sidebar-credit">Interlude <span aria-hidden="true">·</span> Built for listening together</p>
    </div>
  );
}
