// Owner: C (Sudenaz). Login page (WBS-2.2, FR-05, FR-06).

import { useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { paths } from '../../app/paths';
import { useSession } from '../../auth/SessionContext';
import { ApiError } from '../../lib/api/client';
import { AuthTabs } from './AuthTabs';
import { FormField } from './FormField';

type LoginLocationState = { from?: unknown; registered?: boolean; email?: string };
type LoginErrors = { email?: string; password?: string };

/** Same-site paths only, so a crafted link cannot send the user to another website. */
function safeRedirect(from: unknown): string {
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//')) return paths.home;
  if (from.startsWith(paths.login) || from.startsWith(paths.register)) return paths.home;
  return from;
}

function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    // Unknown e-mail, wrong password and inactive account get the same message (FR-06).
    if (error.status === 400 || error.status === 401) return 'Incorrect e-mail or password.';
    if (error.status === 429) return 'Too many attempts. Please wait a moment and try again.';
  }
  return 'Something went wrong. Please try again.';
}

export function LoginPage() {
  const { session, login } = useSession();
  const location = useLocation();
  const state = (location.state ?? {}) as LoginLocationState;

  const [email, setEmail] = useState(state.email ?? '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<LoginErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Also performs the redirect after a successful sign-in, because login() updates the session.
  if (session.status === 'authenticated') {
    return <Navigate to={safeRedirect(state.from)} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: LoginErrors = {};
    if (!email.trim()) nextErrors.email = 'Enter your e-mail address.';
    if (!password) nextErrors.password = 'Enter your password.';
    setErrors(nextErrors);
    setFormError(null);
    if (nextErrors.email || nextErrors.password) return;

    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
    } catch (error) {
      setFormError(loginErrorMessage(error));
      setSubmitting(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="login-title">
      <AuthTabs />
      <h1 id="login-title">Sign in</h1>
      <p className="auth-lede">Welcome back. Your music and listening rooms are waiting.</p>

      {state.registered && !formError && (
        <p className="auth-banner auth-banner-success" role="status">
          Your account is ready. Sign in to continue.
        </p>
      )}
      {formError && <p className="auth-banner auth-banner-error" role="alert">{formError}</p>}

      <form className="auth-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <FormField
          id="login-email"
          label="E-mail"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
        />
        <FormField
          id="login-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
        />
        <button type="submit" className="button button-primary" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </section>
  );
}
