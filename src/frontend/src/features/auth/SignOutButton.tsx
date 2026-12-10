// Owner: C (Sudenaz). Sign-out control for the shared navigation (WBS-2.2, FR-07).

import { useState } from 'react';
import { useSession } from '../../auth/SessionContext';
import { Icon } from '../../components/Icon';

export function SignOutButton() {
  const { session, logout } = useSession();
  const [signingOut, setSigningOut] = useState(false);

  if (session.status !== 'authenticated') return null;

  async function handleSignOut() {
    setSigningOut(true);
    try {
      // Clears the session; RequireSession then redirects protected pages to /login.
      await logout();
    } catch {
      // logout() already cleared the local session; the guard still redirects.
    }
  }

  return (
    <div className="nav-account">
      {session.username && (
        <p className="nav-account-name">
          Signed in as <strong>{session.username}</strong>
        </p>
      )}
      <button
        type="button"
        className="nav-item nav-sign-out"
        onClick={() => void handleSignOut()}
        disabled={signingOut}
      >
        <Icon name="arrow" />
        <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
      </button>
    </div>
  );
}
