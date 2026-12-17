import {
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { SongRequestsPanel } from '../../src/features/rooms/SongRequestsPanel';
import type { ChatMessage } from '../../src/features/rooms/api';

// People and songs are links now, so everything renders inside a router.
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

const song = { id: 10, title: 'Test Song' };

const request: ChatMessage = {
  id: 1,
  kind: 'request',
  author: { id: 2, username: 'listener' },
  text: '',
  song,
  request_status: 'pending',
  created_at: '2026-12-13T12:00:00Z',
};

describe('SongRequestsPanel', () => {
  it('displays an empty state', () => {
    render(
      <SongRequestsPanel
        messages={[]}
        isHost={false}
        connected
      />,
    );

    expect(screen.getByText(
      'No song requests in loaded messages.',
    )).toBeTruthy();
  });

  it('displays pending requests', () => {
    render(
      <SongRequestsPanel
        messages={[request]}
        isHost={false}
        connected
      />,
    );

    expect(screen.getByText('Test Song')).toBeTruthy();
    expect(screen.getByText('Pending')).toBeTruthy();
  });

  it('hides moderation controls from participants', () => {
    render(
      <SongRequestsPanel
        messages={[request]}
        isHost={false}
        connected
      />,
    );

    expect(screen.queryByText('Approve')).toBeNull();
    expect(screen.queryByText('Reject')).toBeNull();
  });

  it('allows host approval', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined);

    render(
      <SongRequestsPanel
        messages={[request]}
        isHost
        connected
        onDecision={onDecision}
      />,
    );

    fireEvent.click(screen.getByText('Approve'));

    await waitFor(() => {
      expect(onDecision).toHaveBeenCalledWith(1, 'approve');
    });
  });

  it('allows host rejection', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined);

    render(
      <SongRequestsPanel
        messages={[request]}
        isHost
        connected
        onDecision={onDecision}
      />,
    );

    fireEvent.click(screen.getByText('Reject'));

    await waitFor(() => {
      expect(onDecision).toHaveBeenCalledWith(1, 'reject');
    });
  });

  it('disables submission without backend integration', () => {
    render(
      <SongRequestsPanel
        messages={[]}
        isHost={false}
        connected
      />,
    );

    const button = screen.getByRole('button', {
      name: 'Request a song',
    }) as HTMLButtonElement;

    expect(button.disabled).toBe(true);
  });

  it('disables submission while disconnected', () => {
    render(
      <SongRequestsPanel
        messages={[]}
        isHost={false}
        connected={false}
        searchSongs={vi.fn()}
        onRequest={vi.fn()}
      />,
    );

    const button = screen.getByRole('button', {
      name: 'Request a song',
    }) as HTMLButtonElement;

    expect(button.disabled).toBe(true);
  });

  it('supports searching and requesting a song', async () => {
    const searchSongs = vi.fn().mockResolvedValue([song]);
    const onRequest = vi.fn().mockResolvedValue(undefined);

    render(
      <SongRequestsPanel
        messages={[]}
        isHost={false}
        connected
        searchSongs={searchSongs}
        onRequest={onRequest}
      />,
    );

    fireEvent.click(screen.getByText('Request a song'));

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Test' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Search',
    }));

    fireEvent.click(await screen.findByRole('button', {
      name: 'Request Test Song',
    }));

    await waitFor(() => {
      expect(onRequest).toHaveBeenCalledWith(song);
    });
  });

  it('displays queued and rejected statuses', () => {
    render(
      <SongRequestsPanel
        messages={[
          { ...request, request_status: 'queued' },
          { ...request, id: 2, request_status: 'rejected' },
        ]}
        isHost
        connected
      />,
    );

    expect(screen.getByText('Queued')).toBeTruthy();
    expect(screen.getByText('Rejected')).toBeTruthy();
    expect(screen.queryByText('Approve')).toBeNull();
  });
});

describe('Song requests without backend integration', () => {
  it('allows browsing but prevents request submission', async () => {
    const searchSongs = vi.fn().mockResolvedValue([song]);

    render(
      <SongRequestsPanel
        messages={[]}
        isHost={false}
        connected
        searchSongs={searchSongs}
      />,
    );

    fireEvent.click(screen.getByText('Browse songs'));

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Test' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Search',
    }));

    const button = await screen.findByRole('button', {
      name: 'Request Test Song',
    }) as HTMLButtonElement;

    expect(searchSongs).toHaveBeenCalledWith('Test');
    expect(button.disabled).toBe(true);
  });

  it('handles catalogue search errors', async () => {
    const searchSongs = vi.fn().mockRejectedValue(
      new Error('Network error'),
    );

    render(
      <SongRequestsPanel
        messages={[]}
        isHost={false}
        connected
        searchSongs={searchSongs}
      />,
    );

    fireEvent.click(screen.getByText('Browse songs'));

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Test' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Search',
    }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Unable to search songs.')).toBeTruthy();
  });

  it('handles empty search results', async () => {
    const searchSongs = vi.fn().mockResolvedValue([]);

    render(
      <SongRequestsPanel
        messages={[]}
        isHost={false}
        connected
        searchSongs={searchSongs}
      />,
    );

    fireEvent.click(screen.getByText('Browse songs'));

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Unknown' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Search',
    }));

    expect(await screen.findByText('No songs found.')).toBeTruthy();
  });
});

describe('Compact Song Requests layout', () => {
  it('shows only the browse button when collapsed', () => {
    render(
      <SongRequestsPanel
        compact
        messages={[]}
        isHost={false}
        connected
        searchSongs={vi.fn()}
      />,
    );

    const button = screen.getByRole('button', {
      name: 'Browse songs',
    });

    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('region', {
      name: 'Song requests',
    })).toBeNull();
  });

  it('opens the search interface and collapses again', () => {
    render(
      <SongRequestsPanel
        compact
        messages={[]}
        isHost={false}
        connected
        searchSongs={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText('Browse songs'));

    expect(screen.getByRole('searchbox')).toBeTruthy();

    expect(screen.getByRole('dialog', { name: 'Song requests' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.getByText('Browse songs')).toBeTruthy();

    fireEvent.click(screen.getByText('Browse songs'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('supports catalogue search in compact mode', async () => {
    const searchSongs = vi.fn().mockResolvedValue([song]);

    render(
      <SongRequestsPanel
        compact
        messages={[]}
        isHost={false}
        connected
        searchSongs={searchSongs}
      />,
    );

    fireEvent.click(screen.getByText('Browse songs'));

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Test' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Search',
    }));

    const button = await screen.findByRole('button', {
      name: 'Request Test Song',
    }) as HTMLButtonElement;

    expect(searchSongs).toHaveBeenCalledWith('Test');
    expect(button.disabled).toBe(true);
  });
});
