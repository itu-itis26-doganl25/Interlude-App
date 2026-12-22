// Owner: C (Sudenaz). Account settings page (WBS-4.6, FR-59, FR-63).
//   /settings: privacy and playback switches, e-mail, password, account deletion.

import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useSession } from '../../auth/SessionContext';
import { clearAnalyticsStorage } from '../../lib/analytics/eventQueue';
import { ApiError } from '../../lib/api/client';
import { getFieldErrors } from '../auth/api';
import { FormField } from '../auth/FormField';
import { ErrorState, LoadingState } from '../catalogue/shared';
import {
  changeEmail, changePassword, deleteAccount, getAccount, getSettings, updateSettings,
} from './api';
import type { Settings } from './api';
import '../profiles/profiles.css';
import './settings.css';

const MIN_PASSWORD = 8;

type Errors<F extends string> = Partial<Record<F | 'form', string>>;

/** The server's field errors, one message per field; anything else becomes one form message. */
function formErrors<F extends string>(error: unknown, fields: readonly F[], fallback: string): Errors<F> {
  const server = getFieldErrors(error);
  const result: Errors<F> = {};
  for (const field of fields) {
    if (server?.[field]?.length) result[field] = server[field][0];
  }
  if (Object.keys(result).length > 0) return result;
  if (error instanceof ApiError && error.status === 401) return { form: 'Please sign in again.' } as Errors<F>;
  if (error instanceof ApiError && error.status === 403) return { form: error.message } as Errors<F>;
  return { form: fallback } as Errors<F>;
}

export function SettingsPage() {
  return (
    <section className="page-container cat-page" aria-labelledby="settings-title">
      <h1 id="settings-title" className="page-heading">Settings</h1>
      <p className="page-lede">Choose what others see and how playback behaves, and manage your account.</p>
      {/* Two columns on wide screens: preferences and account removal on the left,
          e-mail and password on the right. One column on narrow screens. */}
      <div className="settings-sections">
        <div className="settings-column">
          <PreferenceSections />
          <DeleteAccountSection />
        </div>
        <div className="settings-column">
          <EmailSection />
          <PasswordSection />
        </div>
      </div>
    </section>
  );
}

function Section({ id, title, danger = false, children }: {
  id: string;
  title: string;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={`settings-section${danger ? ' settings-danger' : ''}`} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

// ---------- Privacy and playback switches ----------

type Group = 'Privacy' | 'Playback';

/** `hide`: the switch shows the opposite of the stored "show_…" value. */
const SWITCHES: { key: keyof Settings; group: Group; label: string; hint: string; hide?: boolean }[] = [
  {
    key: 'show_listening_now', group: 'Privacy', hide: true,
    label: "Hide what I'm listening to",
    hint: 'Friends no longer see the song you are playing or the room you are in.',
  },
  {
    key: 'show_recently_played', group: 'Privacy', hide: true,
    label: 'Hide my recently played songs',
    hint: 'Others no longer see them on your profile. You still do.',
  },
  {
    key: 'autoplay', group: 'Playback',
    label: 'Autoplay',
    hint: 'Keep playing similar songs when your queue ends.',
  },
  {
    key: 'data_saver', group: 'Playback',
    label: 'Data saver',
    hint: 'Use less mobile data in the Interlude app.',
  },
];

function PreferenceSections() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<{ group: Group; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getSettings()
      .then((loaded) => { if (!cancelled) setSettings(loaded); })
      .catch(() => { if (!cancelled) setLoadFailed(true); });
    return () => { cancelled = true; };
  }, [attempt]);

  async function save(key: keyof Settings, value: boolean, group: Group) {
    if (!settings) return;
    const before = settings;
    setSettings({ ...settings, [key]: value }); // show the change at once
    setSaveError(null);
    setSaving(true);
    try {
      setSettings(await updateSettings({ [key]: value }));
    } catch {
      setSettings(before); // undo: the switch shows what is really saved
      setSaveError({ group, text: 'Your change could not be saved. Please try again.' });
    } finally {
      setSaving(false);
    }
  }

  if (loadFailed || !settings) {
    return (
      <Section id="settings-preferences" title="Privacy and playback">
        {loadFailed
          ? <ErrorState message="Your settings could not be loaded."
              onRetry={() => { setLoadFailed(false); setAttempt((n) => n + 1); }} />
          : <LoadingState label="Loading settings…" />}
      </Section>
    );
  }

  return (
    <>
      {(['Privacy', 'Playback'] as const).map((group) => (
        <Section key={group} id={`settings-${group.toLowerCase()}`} title={group}>
          {SWITCHES.filter((item) => item.group === group).map((item) => (
            <Switch
              key={item.key}
              id={`setting-${item.key}`}
              label={item.label}
              hint={item.hint}
              checked={item.hide ? !settings[item.key] : settings[item.key]}
              disabled={saving}
              onChange={(checked) => void save(item.key, item.hide ? !checked : checked, group)}
            />
          ))}
          {saveError?.group === group && (
            <p className="auth-banner auth-banner-error" role="alert">{saveError.text}</p>
          )}
        </Section>
      ))}
    </>
  );
}

function Switch({ id, label, hint, checked, disabled, onChange }: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="settings-switch">
      <span className="settings-switch-text">
        <label htmlFor={id}>{label}</label>
        <small id={`${id}-hint`}>{hint}</small>
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.target.checked)}
      />
    </div>
  );
}

// ---------- E-mail ----------

function EmailSection() {
  const [current, setCurrent] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors<'email' | 'password'>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getAccount()
      .then((user) => { if (!cancelled) setCurrent(user.email); })
      .catch(() => {}); // the form still works without showing the current address
    return () => { cancelled = true; };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: Errors<'email' | 'password'> = {};
    if (!email.trim()) next.email = 'Enter your new e-mail address.';
    if (!password) next.password = 'Enter your password to confirm.';
    setErrors(next);
    setSaved(false);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const user = await changeEmail(email.trim(), password);
      setCurrent(user.email);
      setEmail('');
      setPassword('');
      setSaved(true);
    } catch (error) {
      setErrors(formErrors(error, ['email', 'password'] as const,
        'Your e-mail address could not be changed. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section id="settings-email" title="E-mail address">
      {current && <p className="settings-current">Current address: <strong>{current}</strong></p>}
      {saved && (
        <p className="auth-banner auth-banner-success" role="status">
          Your e-mail address was changed. Use it to sign in from now on.
        </p>
      )}
      {errors.form && <p className="auth-banner auth-banner-error" role="alert">{errors.form}</p>}
      <form className="profile-edit-form settings-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <FormField id="settings-new-email" label="New e-mail address" type="email" autoComplete="email"
          value={email} onChange={(event) => setEmail(event.target.value)} error={errors.email} />
        <FormField id="settings-email-password" label="Confirm with your password" type="password"
          autoComplete="current-password" value={password}
          onChange={(event) => setPassword(event.target.value)} error={errors.password} />
        <button type="submit" className="button button-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Change e-mail'}
        </button>
      </form>
    </Section>
  );
}

// ---------- Password ----------

type PasswordField = 'current_password' | 'new_password' | 'repeat';

function PasswordSection() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [errors, setErrors] = useState<Errors<PasswordField>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Quick checks in the browser; the server's password rules stay the final judge.
    const found: Errors<PasswordField> = {};
    if (!current) found.current_password = 'Enter your current password.';
    if (next.length < MIN_PASSWORD) found.new_password = `Use at least ${MIN_PASSWORD} characters.`;
    if (repeat !== next) found.repeat = 'The passwords do not match.';
    setErrors(found);
    setSaved(false);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setRepeat('');
      setSaved(true);
    } catch (error) {
      setErrors(formErrors(error, ['current_password', 'new_password'] as const,
        'Your password could not be changed. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section id="settings-password" title="Password">
      {saved && (
        <p className="auth-banner auth-banner-success" role="status">
          Your password was changed. You were signed out on your other devices.
        </p>
      )}
      {errors.form && <p className="auth-banner auth-banner-error" role="alert">{errors.form}</p>}
      <form className="profile-edit-form settings-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <FormField id="settings-current-password" label="Current password" type="password"
          autoComplete="current-password" value={current}
          onChange={(event) => setCurrent(event.target.value)} error={errors.current_password} />
        <FormField id="settings-new-password" label="New password" type="password"
          autoComplete="new-password" value={next}
          onChange={(event) => setNext(event.target.value)} error={errors.new_password} />
        <FormField id="settings-repeat-password" label="Repeat new password" type="password"
          autoComplete="new-password" value={repeat}
          onChange={(event) => setRepeat(event.target.value)} error={errors.repeat} />
        <button type="submit" className="button button-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </Section>
  );
}

// ---------- Delete account ----------

function DeleteAccountSection() {
  const { session, setSession } = useSession();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<Errors<'password'>>({});
  const [deleting, setDeleting] = useState(false);

  const role = session.status === 'authenticated' ? session.role : null;

  function cancel() {
    setOpen(false);
    setPassword('');
    setConfirmed(false);
    setErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password) {
      setErrors({ password: 'Enter your password to confirm.' });
      return;
    }
    setErrors({});
    setDeleting(true);
    try {
      await deleteAccount(password);
      if (session.status === 'authenticated') clearAnalyticsStorage(session.userId);
      // The server already ended the session; becoming a guest opens the sign-in page.
      setSession({ status: 'guest' });
    } catch (error) {
      setErrors(formErrors(error, ['password'] as const,
        'Your account could not be deleted. Please try again.'));
      setDeleting(false);
    }
  }

  return (
    <Section id="settings-delete" title="Delete account" danger>
      <p className="settings-current">
        Deleting your account removes your profile, playlists, likes and follows
        {role === 'musician' ? ', and all of your songs and albums' : ''}. This cannot be undone.
      </p>

      {role === 'admin' && (
        <p className="settings-current">
          Admin accounts cannot be deleted here. Ask another admin to change your role first.
        </p>
      )}

      {role !== 'admin' && !open && (
        <button type="button" className="button settings-danger-button" onClick={() => setOpen(true)}>
          Delete my account…
        </button>
      )}

      {role !== 'admin' && open && (
        <form className="profile-edit-form settings-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
          {errors.form && <p className="auth-banner auth-banner-error" role="alert">{errors.form}</p>}
          <FormField id="settings-delete-password" label="Your password" type="password"
            autoComplete="current-password" value={password}
            onChange={(event) => setPassword(event.target.value)} error={errors.password} />
          <label className="settings-check">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            I understand that my account is deleted for good and this cannot be undone.
          </label>
          <div className="settings-actions">
            <button type="submit" className="button settings-danger-button" disabled={!confirmed || deleting}>
              {deleting ? 'Deleting…' : 'Delete my account'}
            </button>
            <button type="button" className="button button-ghost" onClick={cancel}>Cancel</button>
          </div>
        </form>
      )}
    </Section>
  );
}