import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { paths } from '../../src/app/paths';
import * as catalogue from '../../src/features/catalogue/api';
import type { Song } from '../../src/features/catalogue/api';
import * as moderation from '../../src/features/moderation/api';
import { ReportPage } from '../../src/features/moderation/ReportPage';
import * as profiles from '../../src/features/profiles/api';
import type { MusicianProfile, Profile } from '../../src/features/profiles/api';
import { ApiError } from '../../src/lib/api/client';

vi.mock('../../src/features/profiles/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/profiles/api')>()),
  getProfile: vi.fn(),
}));
vi.mock('../../src/features/catalogue/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/features/catalogue/api')>();
  return { ...original, catalogueApi: { ...original.catalogueApi, songs: vi.fn() } };
});
vi.mock('../../src/features/moderation/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/moderation/api')>()),
  submitReport: vi.fn(),
}));

const getProfile = vi.mocked(profiles.getProfile);
const songs = vi.mocked(catalogue.catalogueApi.songs);
const submitReport = vi.mocked(moderation.submitReport);

const band = { id: 5, username: 'blueband', display_name: 'The Blue Band', avatar_url: null, role: 'musician' as const };

function musician(changes: Partial<MusicianProfile> = {}): Profile {
  return {
    user: band, bio: '', links: [], is_me: false, follower_count: 0, following_count: 0, is_following: false,
    popular_songs: [], albums: [], ...changes,
  };
}

function song(id: number, title: string, changes: Partial<Song> = {}): Song {
  return {
    id, title, artist: { id: 5, username: 'blueband' }, album: null, album_title: null, track_number: null,
    genres: [], cover: null, duration_seconds: 200, is_published: true, like_count: 0, is_liked: false,
    created_at: '2026-12-01T00:00:00Z', ...changes,
  };
}

function page(results: Song[]) {
  return { count: results.length, next: null, previous: null, results };
}

function openAt(path = '/musicians/5/report') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={paths.reportMusician} element={<ReportPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const songField = () => screen.getByLabelText('Song');
const descriptionField = () => screen.getByLabelText('What is the problem?');
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send report' }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('report page (WBS-3.3, FR-52)', () => {
  it('reports the chosen song and confirms it', async () => {
    getProfile.mockResolvedValue(musician());
    songs.mockResolvedValue(page([song(31, 'Blue Hour', { album_title: 'Nights' }), song(32, 'Deep Blue')]));
    submitReport.mockResolvedValue({ id: 1, song: 31, description: '', status: 'open', created_at: '' });
    openAt();

    await screen.findByText(/which of The Blue Band’s songs/);
    expect(songs).toHaveBeenCalledWith(expect.objectContaining({ artist: 5 }));
    expect(screen.getByRole('option', { name: 'Blue Hour (Nights)' })).toBeInTheDocument();

    fireEvent.change(songField(), { target: { value: '31' } });
    fireEvent.change(descriptionField(), { target: { value: '  The chorus is my song from 2019.  ' } });
    send();

    expect(await screen.findByText('Your report was sent')).toBeInTheDocument();
    expect(submitReport).toHaveBeenCalledWith(31, 'The chorus is my song from 2019.');
    expect(screen.getByText(/report about “Blue Hour”/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to The Blue Band’s profile' }))
      .toHaveAttribute('href', '/musicians/5');
  });

  it('asks for a song and a description before sending', async () => {
    getProfile.mockResolvedValue(musician());
    songs.mockResolvedValue(page([song(31, 'Blue Hour')]));
    openAt();

    await screen.findByLabelText('Song');
    send();

    expect(screen.getByText('Choose the song you are reporting.')).toBeInTheDocument();
    expect(screen.getByText('Describe how this song violates your copyright.')).toBeInTheDocument();
    expect(songField()).toHaveAttribute('aria-invalid', 'true');
    expect(submitReport).not.toHaveBeenCalled();
  });

  it('shows the server’s answer under the field', async () => {
    getProfile.mockResolvedValue(musician());
    songs.mockResolvedValue(page([song(31, 'Blue Hour')]));
    submitReport.mockRejectedValue(new ApiError(400, 'Invalid input.', {
      error: { code: 'validation_error', message: 'Invalid input.', fields: { song: ['You have already reported this song.'] } },
    }, 'validation_error'));
    openAt();

    fireEvent.change(await screen.findByLabelText('Song'), { target: { value: '31' } });
    fireEvent.change(descriptionField(), { target: { value: 'Copied.' } });
    send();

    expect(await screen.findByText('You have already reported this song.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send report' })).toBeEnabled();
  });

  it('only offers published songs', async () => {
    getProfile.mockResolvedValue(musician());
    songs.mockResolvedValue(page([song(31, 'Blue Hour'), song(33, 'Draft', { is_published: false })]));
    openAt();

    await screen.findByLabelText('Song');
    expect(screen.queryByRole('option', { name: 'Draft' })).not.toBeInTheDocument();
  });

  it('does not let musicians report themselves', async () => {
    getProfile.mockResolvedValue(musician({ is_me: true }));
    songs.mockResolvedValue(page([song(31, 'Blue Hour')]));
    openAt();

    expect(await screen.findByText('You cannot report your own songs.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send report' })).not.toBeInTheDocument();
  });

  it('says so when the musician has nothing to report', async () => {
    getProfile.mockResolvedValue(musician());
    songs.mockResolvedValue(page([]));
    openAt();

    expect(await screen.findByText('The Blue Band has no published songs to report.')).toBeInTheDocument();
  });

  it.each([
    ['does not exist', null],
    ['is a listener', musician({ user: { ...band, role: 'listener' } })],
  ])('says the musician was not found when the account %s', async (_, profile) => {
    getProfile.mockResolvedValue(profile);
    openAt();

    expect(await screen.findByText('This musician could not be found.')).toBeInTheDocument();
    expect(songs).not.toHaveBeenCalled();
  });

  it('offers a retry when loading fails', async () => {
    getProfile.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(musician());
    songs.mockResolvedValue(page([song(31, 'Blue Hour')]));
    openAt();

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByLabelText('Song')).toBeInTheDocument());
  });
});
