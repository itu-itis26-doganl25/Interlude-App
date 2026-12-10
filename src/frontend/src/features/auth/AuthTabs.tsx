// Owner: C (Sudenaz). Tabs between the login and registration pages (UI-01).

import { NavLink } from 'react-router-dom';
import { paths } from '../../app/paths';

export function AuthTabs() {
  return (
    <nav className="auth-tabs" aria-label="Account">
      <NavLink to={paths.login} className="auth-tab">Sign in</NavLink>
      <NavLink to={paths.register} className="auth-tab">Create account</NavLink>
    </nav>
  );
}
