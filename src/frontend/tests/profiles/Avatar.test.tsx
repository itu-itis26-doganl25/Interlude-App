import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar } from '../../src/features/profiles/Avatar';

const person = {
  username: 'sudi',
  display_name: 'Sudi H',
  avatar_url: 'https://cdn.example/expired.png',
};

describe('Avatar', () => {
  it('shows the picture', () => {
    const { container } = render(<Avatar person={person} />);

    expect(container.querySelector('img')).toHaveAttribute('src', person.avatar_url);
  });

  it('shows the initials when there is no picture', () => {
    render(<Avatar person={{ ...person, avatar_url: null }} />);

    expect(screen.getByText('SH')).toBeInTheDocument();
  });

  it('falls back to the initials when the picture cannot be loaded', () => {
    const { container } = render(<Avatar person={person} />);

    fireEvent.error(container.querySelector('img') as HTMLImageElement);

    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('SH')).toBeInTheDocument();
  });
});