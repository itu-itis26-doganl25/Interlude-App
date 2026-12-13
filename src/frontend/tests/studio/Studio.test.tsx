import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { studioRoutes } from '../../src/features/studio/routes';
import type { StudioSong } from '../../src/features/studio/api';
import type { Album } from '../../src/features/catalogue/api';

const me = { id: 5, username: 'radiohead' };

function song(id: number, title: string, extra: Partial<StudioSong> = {}): StudioSong {
  return {
    id, title, artist: me, album: null, album_title: null, track_number: null, genres: ['Rock'],
    cover: null, duration_seconds: 200, is_published: true, rights_confirmed: true,
    like_count: 0, is_liked: false, created_at: '2026-12-01T10:00:00Z', ...extra,
  };
}

function album(id: number, title: string, extra: Partial<Album> = {}): Album {
  return {
    id, title, artist: me, description: '', cover: null, release_date: '2026-10-10',
    song_count: 2, created_at: '2026-11-01T10:00:00Z', ...extra,
  };
}

const page = <T,>(results: T[], count = results.length) => ({ count, next: null, previous: null, results });

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

type Handler = (path: string, init: RequestInit) => Response | undefined;

/** Answers the Studio calls; `handler` can answer first. */
function mockApi(handler: Handler = () => undefined, data: { songs?: StudioSong[]; albums?: Album[] } = {}) {
  const mock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://test');
    const path = url.pathname;
    const answer = handler(path + url.search, init);
    if (answer) return answer;
    if (path === '/api/catalogue/songs/mine/') return json(page(data.songs ?? []));
    if (path === '/api/catalogue/albums/mine/') return json(page(data.albums ?? []));
    if (path === '/api/catalogue/genres/') {
      return json(['Indie', 'Jazz', 'Rock', 'Shoegaze'].map((name, i) => ({ id: i + 1, name })));
    }
    return json({ error: { code: 'not_found', message: 'Not found.' } }, 404);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

const calls = (mock: ReturnType<typeof mockApi>, method: string) =>
  mock.mock.calls.filter(([, init]) => init?.method === method);

function Location() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

function openAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>{studioRoutes}</Routes>
      <Routes><Route path="*" element={<Location />} /></Routes>
    </MemoryRouter>,
  );
}

function file(name: string, size = 1024, type = 'audio/mpeg') {
  const created = new File(['x'], name, { type });
  Object.defineProperty(created, 'size', { value: size });
  return created;
}

const choose = (label: string, chosen: File) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [chosen] } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Studio page', () => {
  it('lists your songs, drafts included, with their status', async () => {
    mockApi(undefined, {
      songs: [song(1, 'Airbag'), song(2, 'Demo', { is_published: false, album_title: 'OK' })],
    });
    openAt('/studio');

    const list = await screen.findByRole('list', { name: 'Your songs' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Airbag');
    expect(rows[0]).toHaveTextContent('Published');
    expect(rows[1]).toHaveTextContent('Draft');
    expect(rows[1]).toHaveTextContent('OK');
    expect(within(rows[1]).getByRole('link', { name: 'Edit Demo' }))
      .toHaveAttribute('href', '/studio/songs/2/edit');
    expect(screen.getByRole('link', { name: 'Upload a song' })).toHaveAttribute('href', '/studio/upload');
  });

  it('publishes and unpublishes a song', async () => {
    const mock = mockApi((path, init) => (path === '/api/catalogue/songs/2/' && init.method === 'PATCH'
      ? json(song(2, 'Demo', { is_published: JSON.parse(String(init.body)).is_published }))
      : undefined), { songs: [song(2, 'Demo', { is_published: false })] });
    openAt('/studio');

    fireEvent.click(await screen.findByRole('button', { name: 'Publish Demo' }));

    expect(await screen.findByRole('button', { name: 'Unpublish Demo' })).toHaveAttribute('aria-pressed', 'true');
    expect(JSON.parse(String(calls(mock, 'PATCH')[0][1]?.body))).toEqual({ is_published: true });
  });

  it('explains why a song without the rights tick cannot be published', async () => {
    mockApi((_path, init) => (init.method === 'PATCH'
      ? json({ error: { code: 'invalid', message: 'x', fields: { rights_confirmed: ['Confirm'] } } }, 400)
      : undefined), { songs: [song(2, 'Demo', { is_published: false, rights_confirmed: false })] });
    openAt('/studio');

    fireEvent.click(await screen.findByRole('button', { name: 'Publish Demo' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('edit it and confirm you hold the rights');
    expect(screen.getByRole('button', { name: 'Publish Demo' })).toBeInTheDocument();
  });

  it('deletes a song after confirming', async () => {
    let songs = [song(1, 'Airbag'), song(2, 'Demo')];
    const mock = mockApi((path, init) => {
      if (path === '/api/catalogue/songs/2/' && init.method === 'DELETE') {
        songs = songs.filter((item) => item.id !== 2);
        return new Response(null, { status: 204 });
      }
      if (path.startsWith('/api/catalogue/songs/mine/')) return json(page(songs));
      return undefined;
    });
    openAt('/studio');

    fireEvent.click(await screen.findByRole('button', { name: 'Delete Demo' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete song?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Deleted “Demo”.');
    await waitFor(() => expect(screen.queryByText('Demo')).not.toBeInTheDocument());
    expect(calls(mock, 'DELETE')).toHaveLength(1);
  });

  it('invites you to upload when you have no songs', async () => {
    mockApi();
    openAt('/studio');
    expect(await screen.findByRole('heading', { name: 'No songs yet' })).toBeInTheDocument();
  });

  it('loads more songs with Show more', async () => {
    const mock = mockApi((path) => (path.startsWith('/api/catalogue/songs/mine/')
      ? json(path.includes('page=2')
        ? page([song(21, 'Late one')], 21)
        : page(Array.from({ length: 20 }, (_, i) => song(i + 1, `Song ${i + 1}`)), 21))
      : undefined));
    openAt('/studio');

    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));

    expect(await screen.findByText('Late one')).toBeInTheDocument();
    expect(mock.mock.calls.some(([url]) => url.includes('page=2&page_size=20'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('lists albums and creates a new one', async () => {
    let albums = [album(3, 'OK Computer')];
    const mock = mockApi((path, init) => {
      if (path === '/api/catalogue/albums/' && init.method === 'POST') {
        const created = album(4, String((init.body as FormData).get('title')), { song_count: 0 });
        albums = [created, ...albums];
        return json(created, 201);
      }
      if (path.startsWith('/api/catalogue/albums/mine/')) return json(page(albums));
      return undefined;
    });
    openAt('/studio?tab=albums');

    expect(await screen.findByRole('link', { name: 'OK Computer' })).toHaveAttribute('href', '/albums/3');

    fireEvent.click(screen.getByRole('button', { name: 'New album' }));
    const dialog = screen.getByRole('dialog', { name: 'New album' });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Kid A' } });
    fireEvent.change(within(dialog).getByLabelText(/Release date/), { target: { value: '2026-12-01' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create album' }));

    expect(await screen.findByRole('link', { name: 'Kid A' })).toBeInTheDocument();
    const body = calls(mock, 'POST')[0][1]?.body as FormData;
    expect(body.get('title')).toBe('Kid A');
    expect(body.get('release_date')).toBe('2026-12-01');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Created the album “Kid A”.');
  });

  it('needs an album title', async () => {
    const mock = mockApi();
    openAt('/studio');
    fireEvent.click(await screen.findByRole('button', { name: 'New album' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create album' }));
    expect(await screen.findByText('Give the album a title.')).toBeInTheDocument();
    expect(calls(mock, 'POST')).toHaveLength(0);
  });

  it('deletes an album, keeping its songs', async () => {
    const mock = mockApi((path, init) => (path === '/api/catalogue/albums/3/' && init.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : undefined), { albums: [album(3, 'OK Computer')] });
    openAt('/studio?tab=albums');

    fireEvent.click(await screen.findByRole('button', { name: 'Delete OK Computer' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete album?' });
    expect(dialog).toHaveTextContent('Its songs are kept as singles.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(calls(mock, 'DELETE')).toHaveLength(1));
  });
});

describe('Upload a song', () => {
  it('uploads a song and publishes it', async () => {
    const mock = mockApi((path, init) => (path === '/api/catalogue/songs/' && init.method === 'POST'
      ? json(song(9, String((init.body as FormData).get('title'))), 201)
      : undefined), { albums: [album(3, 'OK Computer')] });
    openAt('/studio/upload');
    await screen.findByLabelText('Audio file');

    const audio = file('night_drive-final.mp3');
    choose('Audio file', audio);
    // A starting title from the file name.
    expect(screen.getByLabelText('Title')).toHaveValue('night drive final');
    expect(screen.getByText(/night_drive-final\.mp3/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Night Drive' } });
    fireEvent.change(screen.getByLabelText('Album'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/Track number/), { target: { value: '4' } });
    const addGenre = screen.getByRole('combobox', { name: 'Add a genre' });
    fireEvent.change(addGenre, { target: { value: 'Indie' } });
    fireEvent.change(addGenre, { target: { value: 'Shoegaze' } });
    fireEvent.click(screen.getByLabelText(/I own this song/));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/studio'));
    const body = calls(mock, 'POST')[0][1]?.body as FormData;
    const fields = [...body.entries()].filter(([key]) => key !== 'audio_file' && key !== 'genres');
    expect(Object.fromEntries(fields)).toEqual({
      title: 'Night Drive', album: '3', track_number: '4',
      rights_confirmed: 'true', is_published: 'true',
    });
    expect(body.getAll('genres')).toEqual(['Indie', 'Shoegaze']);
    expect((body.get('audio_file') as File).name).toBe('night_drive-final.mp3');
    expect(await screen.findByRole('status')).toHaveTextContent('Uploaded and published “Night Drive”.');
  });

  it('saves a draft without the rights tick', async () => {
    const mock = mockApi((_path, init) => (init.method === 'POST'
      ? json(song(9, 'Sketch', { is_published: false, rights_confirmed: false }), 201)
      : undefined));
    openAt('/studio/upload');
    await screen.findByLabelText('Audio file');

    choose('Audio file', file('sketch.wav'));
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));

    // "Uploading..." shows while it sends; then Studio shows the result.
    expect(await screen.findByText(/Uploaded “Sketch” as a draft\./)).toBeInTheDocument();
    const body = calls(mock, 'POST')[0][1]?.body as FormData;
    expect(body.get('is_published')).toBe('false');
    expect(body.get('album')).toBe('');
    expect(body.get('track_number')).toBe('');
  });

  it('needs audio, a title and the rights tick to publish, before sending anything', async () => {
    const mock = mockApi();
    openAt('/studio/upload');
    await screen.findByLabelText('Audio file');

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(screen.getByText('Choose an audio file.')).toBeInTheDocument();
    expect(screen.getByText('Give the song a title.')).toBeInTheDocument();
    expect(screen.getByText('Confirm you hold the rights before publishing.')).toBeInTheDocument();
    expect(calls(mock, 'POST')).toHaveLength(0);
  });

  it('refuses the wrong file type and files that are too large', async () => {
    mockApi();
    openAt('/studio/upload');
    await screen.findByLabelText('Audio file');

    choose('Audio file', file('cover.png', 1024, 'image/png'));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a MP3, WAV, OGG, FLAC, M4A file.');

    choose('Audio file', file('huge.mp3', 51 * 1024 * 1024));
    expect(screen.getByRole('alert')).toHaveTextContent('The file is too large (max 50 MB).');

    choose('Cover image', file('art.gif', 1024, 'image/gif'));
    expect(screen.getAllByRole('alert')[1]).toHaveTextContent('Choose a JPG, JPEG, PNG, WEBP file.');
  });

  it('shows the server’s field errors next to the fields', async () => {
    mockApi((_path, init) => (init.method === 'POST'
      ? json({
        error: {
          code: 'invalid', message: 'track_number: Track 4 already exists on this album.',
          fields: { track_number: ['Track 4 already exists on this album.'] },
        },
      }, 400)
      : undefined), { albums: [album(3, 'OK Computer')] });
    openAt('/studio/upload');
    await screen.findByLabelText('Audio file');

    choose('Audio file', file('song.mp3'));
    fireEvent.change(screen.getByLabelText('Album'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/Track number/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));

    expect(await screen.findByText('Track 4 already exists on this album.')).toBeInTheDocument();
    expect(screen.getByText('Please check the highlighted fields.')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/studio/upload');
  });

  it('makes a new album from the form and picks it', async () => {
    mockApi((path, init) => (path === '/api/catalogue/albums/' && init.method === 'POST'
      ? json(album(7, 'Fresh'), 201)
      : undefined));
    openAt('/studio/upload');
    await screen.findByLabelText('Audio file');

    fireEvent.click(screen.getByRole('button', { name: 'New album' }));
    const dialog = screen.getByRole('dialog', { name: 'New album' });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Fresh' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create album' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Album')).toHaveValue('7');
  });
});

describe('Edit a song', () => {
  it('fills in the song and saves changes without re-uploading the audio', async () => {
    const mock = mockApi((path, init) => {
      if (path === '/api/catalogue/songs/2/' && init.method === 'PATCH') return json(song(2, 'Demo v2'));
      if (path === '/api/catalogue/songs/2/') {
        return json(song(2, 'Demo', { album: 3, album_title: 'OK Computer', track_number: 2, genres: ['Indie'] }));
      }
      return undefined;
    }, { albums: [album(3, 'OK Computer')] });
    openAt('/studio/songs/2/edit');

    expect(await screen.findByLabelText('Title')).toHaveValue('Demo');
    expect(screen.getByLabelText('Album')).toHaveValue('3');
    expect(screen.getByLabelText(/Track number/)).toHaveValue(2);
    expect(screen.getByLabelText(/I own this song/)).toBeChecked();
    expect(screen.getByLabelText(/Published/)).toBeChecked();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Demo v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Saved “Demo v2”.');
    const body = calls(mock, 'PATCH')[0][1]?.body as FormData;
    expect(body.get('title')).toBe('Demo v2');
    expect(body.get('is_published')).toBe('true');
    expect(body.has('audio_file')).toBe(false);
    expect(body.getAll('genres')).toEqual(['Indie']);
  });

  it('picks up to 6 genres and removes them with ×', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = new URL(input, 'http://test').pathname;
      if (path === '/api/catalogue/genres/') {
        return json(['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name, i) => ({ id: i + 1, name })));
      }
      return json(page([]));
    }));
    openAt('/studio/upload');

    const addGenre = await screen.findByRole('combobox', { name: 'Add a genre' });
    await waitFor(() => expect(within(addGenre).getAllByRole('option')).toHaveLength(8));
    for (const name of ['A', 'B', 'C', 'D', 'E', 'F']) {
      fireEvent.change(addGenre, { target: { value: name } });
    }

    const chosen = screen.getByRole('list', { name: 'Chosen genres' });
    expect(within(chosen).getAllByRole('listitem')).toHaveLength(6);
    expect(addGenre).toBeDisabled();
    // A chosen genre is no longer offered.
    expect(within(addGenre).queryByRole('option', { name: 'A' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove C' }));
    expect(within(chosen).getAllByRole('listitem')).toHaveLength(5);
    expect(addGenre).toBeEnabled();
  });

  it('clears every genre with a second request', async () => {
    const mock = mockApi((path, init) => {
      if (path === '/api/catalogue/songs/2/' && init.method === 'PATCH') {
        // The form PATCH can't empty the list; the JSON one does.
        const isJson = typeof init.body === 'string';
        return json(song(2, 'Demo', { genres: isJson ? [] : ['Indie'] }));
      }
      if (path === '/api/catalogue/songs/2/') return json(song(2, 'Demo', { genres: ['Indie'] }));
      return undefined;
    });
    openAt('/studio/songs/2/edit');

    fireEvent.click(await screen.findByRole('button', { name: 'Remove Indie' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Saved “Demo”.');
    const patches = calls(mock, 'PATCH');
    expect(patches).toHaveLength(2);
    expect((patches[0][1]?.body as FormData).has('genres')).toBe(false);
    expect(JSON.parse(String(patches[1][1]?.body))).toEqual({ genres: [] });
  });

  it('says when the song no longer exists', async () => {
    mockApi();
    openAt('/studio/songs/99/edit');
    expect(await screen.findByRole('alert')).toHaveTextContent('This song or album no longer exists.');
  });
});
