// Owner: C (Sudenaz). Registration page (WBS-2.2, FR-03, FR-04).

import { useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { paths } from '../../app/paths';
import { useSession } from '../../auth/SessionContext';
import { ApiError } from '../../lib/api/client';
import { getFieldErrors, register } from './api';
import type { SelfRegisterRole } from './api';
import { AuthTabs } from './AuthTabs';
import { FormField } from './FormField';

type FieldName = 'username' | 'email' | 'password' | 'role';
type RegisterErrors = Partial<Record<FieldName, string>>;
type RegisterValues = { username: string; email: string; password: string };

const FIELD_NAMES: FieldName[] = ['username', 'email', 'password', 'role'];

const ROLE_OPTIONS: { value: SelfRegisterRole; title: string; description: string }[] = [
  { value: 'listener', title: 'Listener', description: 'Discover music and join listening rooms.' },
  { value: 'musician', title: 'Musician', description: 'Share your music and see how it is played.' },
];

// Same rules as Django's username validator; \p{L} also allows letters such as ş and ğ.
const USERNAME_PATTERN = /^[\p{L}\p{N}_.@+-]+$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

/** Quick checks in the browser; the server stays the final judge (common passwords, uniqueness). */
function validate({ username, email, password }: RegisterValues): RegisterErrors {
  const errors: RegisterErrors = {};
  if (!username) errors.username = 'Choose a username.';
  else if (username.length > 150 || !USERNAME_PATTERN.test(username)) {
    errors.username = 'Use up to 150 letters, numbers and @ . + - _ only.';
  }
  if (!email) errors.email = 'Enter your e-mail address.';
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid e-mail address.';
  if (password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return errors;
}

/** Splits a failed request into messages under fields and one message above the form. */
function serverErrors(error: unknown): { fields: RegisterErrors; form: string | null } {
  const fieldErrors = getFieldErrors(error);
  if (fieldErrors) {
    const fields: RegisterErrors = {};
    for (const name of FIELD_NAMES) {
      const messages = fieldErrors[name];
      if (messages?.length) fields[name] = messages[0];
    }
    const form = fieldErrors.non_field_errors?.[0] ?? null;
    if (Object.keys(fields).length > 0 || form) return { fields, form };
  }
  if (error instanceof ApiError) {
    if (error.status === 400) return { fields: {}, form: error.message };
    if (error.status === 429) return { fields: {}, form: 'Too many attempts. Please wait a moment and try again.' };
  }
  return { fields: {}, form: 'Something went wrong. Please try again.' };
}

export function RegisterPage() {
  const { session } = useSession();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<SelfRegisterRole>('listener');
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (session.status === 'authenticated') {
    return <Navigate to={paths.home} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = { username: username.trim(), email: email.trim(), password };
    const nextErrors = validate(values);
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      // Registration does not sign in: the user continues on the login page.
      await register({ ...values, role });
      navigate(paths.login, { state: { registered: true, email: values.email } });
    } catch (error) {
      const result = serverErrors(error);
      setErrors(result.fields);
      setFormError(result.form);
      setSubmitting(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="register-title">
      <AuthTabs />
      <h1 id="register-title">Create an account</h1>
      <p className="auth-lede">Join Interlude as a listener or an independent musician.</p>

      {formError && <p className="auth-banner auth-banner-error" role="alert">{formError}</p>}

      <form className="auth-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <FormField
          id="register-username"
          label="Username"
          autoComplete="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          error={errors.username}
        />
        <FormField
          id="register-email"
          label="E-mail"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
        />
        <FormField
          id="register-password"
          label="Password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
        />

        <fieldset className="auth-roles">
          <legend>I am joining as</legend>
          {ROLE_OPTIONS.map((option) => (
            <label key={option.value} className="auth-role">
              <input
                type="radio"
                name="role"
                value={option.value}
                checked={role === option.value}
                onChange={() => setRole(option.value)}
              />
              <span>
                <strong>{option.title}</strong>
                <small>{option.description}</small>
              </span>
            </label>
          ))}
          {errors.role && <p className="auth-field-error">{errors.role}</p>}
        </fieldset>

        <button type="submit" className="button button-primary" disabled={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>
    </section>
  );
}
