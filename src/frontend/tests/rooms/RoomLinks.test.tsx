// People and songs on the room page open their pages in a new tab, so you stay
// in the room.

import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { RoomSongLink, RoomUserLink } from '../../src/features/rooms/RoomLinks';

const inRouter = (ui: React.ReactElement) => render(ui, { wrapper: MemoryRouter });

describe('Room links', () => {
  it("open another person's profile in a new tab", () => {
    inRouter(<RoomUserLink user={{ id: 9, username: 'mert' }} userId="7" />);
    const link = screen.getByRole('link', { name: 'mert' });
    expect(link).toHaveAttribute('href', '/users/9');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener');
  });

  it('send your own name to your profile page', () => {
    inRouter(<RoomUserLink user={{ id: 7, username: 'listener' }} userId="7" />);
    expect(screen.getByRole('link', { name: 'listener' })).toHaveAttribute('href', '/profile');
  });

  it('open a song page in a new tab', () => {
    inRouter(<RoomSongLink song={{ id: 4, title: 'Midnight' }} />);
    const link = screen.getByRole('link', { name: 'Midnight' });
    expect(link).toHaveAttribute('href', '/tracks/4');
    expect(link).toHaveAttribute('target', '_blank');
  });
});
