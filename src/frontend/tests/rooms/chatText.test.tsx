import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { findLinks } from '../../src/features/rooms/chatLinks';
import { LinkEmbed, LinkifiedText } from '../../src/features/rooms/chatText';

afterEach(cleanup);

describe('Chat links', () => {
  it('finds http(s) links and leaves trailing punctuation out', () => {
    expect(findLinks('see https://example.com/a, and http://x.io/b.').map((url) => url.href))
      .toEqual(['https://example.com/a', 'http://x.io/b']);
    expect(findLinks('javascript:alert(1) ftp://x.io')).toEqual([]);
  });

  it('turns links into anchors that open in a new tab', () => {
    render(<p><LinkifiedText text="go to https://example.com now" /></p>);
    const link = screen.getByRole('link', { name: 'https://example.com' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
    expect(link.parentElement).toHaveTextContent('go to https://example.com now');
  });

  it('previews YouTube links with the thumbnail and images with the picture', () => {
    const { container, unmount } = render(<LinkEmbed text="https://youtu.be/dQw4w9WgXcQ" />);
    expect(screen.getByText('YouTube')).toBeInTheDocument();
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    unmount();

    render(<LinkEmbed text="look https://cdn.example.com/cat.png" />);
    expect(screen.getByRole('img', { name: 'Picture from cdn.example.com' })).toBeInTheDocument();
  });

  it('shows nothing without a link', () => {
    const { container } = render(<LinkEmbed text="no links here" />);
    expect(container).toBeEmptyDOMElement();
  });
});
