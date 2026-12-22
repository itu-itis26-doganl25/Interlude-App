import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// The sidebar's library list loads the library on its own. Page tests queue their
// fetch answers in order, so it is left out of them by default; its own test
// (tests/library/SidebarLibrary.test.tsx) turns it back on with vi.unmock.
vi.mock('../src/components/SidebarLibrary', () => ({ SidebarLibrary: () => null }));

afterEach(() => {
  cleanup();
});
