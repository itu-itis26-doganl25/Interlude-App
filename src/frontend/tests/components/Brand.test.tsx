import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Brand } from '../../src/components/Brand';

function renderBrand() {
  return render(<MemoryRouter><Brand /></MemoryRouter>);
}

describe('Brand', () => {
  it('links home with the wordmark and a decorative CD', () => {
    const { container } = renderBrand();
    const link = screen.getByRole('link', { name: 'Interlude home' });
    expect(link).toHaveAttribute('href', '/');
    expect(link).toHaveTextContent('Interlude.');
    expect(container.querySelector('.brand-cd-slot')).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('.brand-cd')).not.toBeNull();
  });

  it('spins the CD on hover and stays still for reduced motion', () => {
    const animate = vi.fn(() => ({ playbackRate: 0, playState: 'paused', play: vi.fn(), pause: vi.fn(), cancel: vi.fn() }));
    HTMLElement.prototype.animate = animate as unknown as HTMLElement['animate'];
    const matchMedia = vi.fn(() => ({ matches: false }));
    vi.stubGlobal('matchMedia', matchMedia);

    renderBrand();
    fireEvent.pointerEnter(screen.getByRole('link'));
    expect(animate).toHaveBeenCalledTimes(1);

    animate.mockClear();
    matchMedia.mockReturnValue({ matches: true });
    const { getAllByRole } = renderBrand();
    fireEvent.pointerEnter(getAllByRole('link')[1]);
    expect(animate).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
