import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from '../../src/auth/SessionContext';
import type { AccountRole } from '../../src/auth/SessionContext';
import * as settingsApi from '../../src/features/settings/api';
import { SettingsPage } from '../../src/features/settings/SettingsPage';
import { ApiError } from '../../src/lib/api/client';

vi.mock('../../src/features/settings/api');
const api = vi.mocked(settingsApi);

const defaults = { show_listening_now: true, show_recently_played: true, autoplay: true, data_saver: false };
const account = { id: 7, username: 'sudi', email: 'sudi@example.com', role: 'listener' as const };

function validationError(fields: Record<string, string[]>) {
  return new ApiError(400, 'Invalid input.', {
    error: { code: 'validation_error', message: 'Invalid input.', fields },
  }, 'validation_error');
}

/** Shows whether the page signed the user out. */
function SessionStatus() {
  const { session } = useSession();
  return <p data-testid="session">{session.status}</p>;
}

function open(role: AccountRole = 'listener') {
  return render(
    <SessionProvider initialValue={{ status: 'authenticated', role, userId: '7' }}>
      <MemoryRouter>
        <SettingsPage />
        <SessionStatus />
      </MemoryRouter>
    </SessionProvider>,
  );
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  api.getSettings.mockResolvedValue({ ...defaults });
  api.getAccount.mockResolvedValue(account);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('settings switches (WBS-4.6)', () => {
  it('shows privacy as "hide" options and playback as it is', async () => {
    api.getSettings.mockResolvedValue({ ...defaults, show_recently_played: false, data_saver: true });
    open();

    expect(await screen.findByRole('switch', { name: "Hide what I'm listening to" })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Hide my recently played songs' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Autoplay' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Data saver' })).toBeChecked();
  });

  it('hiding the listening status saves show_listening_now: false', async () => {
    api.updateSettings.mockResolvedValue({ ...defaults, show_listening_now: false });
    open();

    const hide = await screen.findByRole('switch', { name: "Hide what I'm listening to" });
    fireEvent.click(hide);

    expect(api.updateSettings).toHaveBeenCalledWith({ show_listening_now: false });
    await waitFor(() => expect(hide).toBeChecked());
  });

  it('undoes the switch when saving fails', async () => {
    api.updateSettings.mockRejectedValue(new Error('offline'));
    open();

    const autoplay = await screen.findByRole('switch', { name: 'Autoplay' });
    fireEvent.click(autoplay);

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved');
    expect(autoplay).toBeChecked();
  });

  it('offers a retry when the settings cannot be loaded', async () => {
    api.getSettings.mockRejectedValueOnce(new Error('offline'));
    open();

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('switch', { name: 'Autoplay' })).toBeInTheDocument();
  });
});

describe('changing the e-mail address', () => {
  it('shows the new address after saving', async () => {
    api.changeEmail.mockResolvedValue({ ...account, email: 'new@example.com' });
    open();

    expect(await screen.findByText('sudi@example.com')).toBeInTheDocument();
    type('New e-mail address', '  new@example.com ');
    type('Confirm with your password', 'pw');
    click('Change e-mail');

    expect(await screen.findByText(/Your e-mail address was changed/)).toBeInTheDocument();
    expect(api.changeEmail).toHaveBeenCalledWith('new@example.com', 'pw');
    expect(screen.getByText('new@example.com')).toBeInTheDocument();
  });

  it('asks for the address and the password first', () => {
    open();
    click('Change e-mail');

    expect(screen.getByText('Enter your new e-mail address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password to confirm.')).toBeInTheDocument();
    expect(api.changeEmail).not.toHaveBeenCalled();
  });

  it('shows the server’s answer under the field', async () => {
    api.changeEmail.mockRejectedValue(validationError({ email: ['A user with this e-mail already exists.'] }));
    open();

    type('New e-mail address', 'taken@example.com');
    type('Confirm with your password', 'pw');
    click('Change e-mail');

    expect(await screen.findByText('A user with this e-mail already exists.')).toBeInTheDocument();
  });
});

describe('changing the password', () => {
  function fill(current: string, next: string, repeat = next) {
    type('Current password', current);
    type('New password', next);
    type('Repeat new password', repeat);
  }

  it('changes it and clears the form', async () => {
    api.changePassword.mockResolvedValue(undefined);
    open();

    fill('old-pass', 'N3w-secret!');
    click('Change password');

    expect(await screen.findByText(/Your password was changed/)).toBeInTheDocument();
    expect(api.changePassword).toHaveBeenCalledWith('old-pass', 'N3w-secret!');
    expect(screen.getByLabelText('Current password')).toHaveValue('');
  });

  it('checks the repeat and the length before sending', () => {
    open();

    fill('old-pass', 'short', 'other');
    click('Change password');

    expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument();
    expect(screen.getByText('The passwords do not match.')).toBeInTheDocument();
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it('shows a wrong current password under its field', async () => {
    api.changePassword.mockRejectedValue(validationError({ current_password: ['Incorrect password.'] }));
    open();

    fill('wrong-pass', 'N3w-secret!');
    click('Change password');

    expect(await screen.findByText('Incorrect password.')).toBeInTheDocument();
  });
});

describe('deleting the account (FR-63)', () => {
  it('needs the password and the confirmation, then signs out', async () => {
    api.deleteAccount.mockResolvedValue(undefined);
    open();

    click('Delete my account…');
    const submit = screen.getByRole('button', { name: 'Delete my account' });
    expect(submit).toBeDisabled();

    type('Your password', 'pw');
    fireEvent.click(screen.getByRole('checkbox', { name: /cannot be undone/ }));
    fireEvent.click(submit);

    await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('guest'));
    expect(api.deleteAccount).toHaveBeenCalledWith('pw');
  });

  it('keeps the account when the password is wrong', async () => {
    api.deleteAccount.mockRejectedValue(validationError({ password: ['Incorrect password.'] }));
    open();

    click('Delete my account…');
    type('Your password', 'wrong');
    fireEvent.click(screen.getByRole('checkbox', { name: /cannot be undone/ }));
    click('Delete my account');

    expect(await screen.findByText('Incorrect password.')).toBeInTheDocument();
    expect(screen.getByTestId('session')).toHaveTextContent('authenticated');
  });

  it('can be cancelled', () => {
    open();

    click('Delete my account…');
    click('Cancel');

    expect(screen.getByRole('button', { name: 'Delete my account…' })).toBeInTheDocument();
    expect(api.deleteAccount).not.toHaveBeenCalled();
  });

  it('tells musicians their songs go too', () => {
    open('musician');
    expect(screen.getByText(/all of your songs and albums/)).toBeInTheDocument();
  });

  it('is not offered to admins', () => {
    open('admin');

    expect(screen.getByText(/Admin accounts cannot be deleted here/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete my account…' })).not.toBeInTheDocument();
  });
});