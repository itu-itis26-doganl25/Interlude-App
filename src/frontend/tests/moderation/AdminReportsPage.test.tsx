import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { paths } from '../../src/app/paths';
import { AdminReportsPage } from '../../src/features/moderation/AdminReportsPage';
import * as moderation from '../../src/features/moderation/api';
import type { Report, ReportStatus } from '../../src/features/moderation/api';
import { ApiError } from '../../src/lib/api/client';

vi.mock('../../src/features/moderation/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/moderation/api')>()),
  listReports: vi.fn(),
  rejectReport: vi.fn(),
  takeDownReport: vi.fn(),
}));

const listReports = vi.mocked(moderation.listReports);
const rejectReport = vi.mocked(moderation.rejectReport);
const takeDownReport = vi.mocked(moderation.takeDownReport);

const band = { id: 5, username: 'blueband', display_name: 'The Blue Band', avatar_url: null, role: 'musician' as const };
const fan = { id: 12, username: 'radfan', display_name: 'Rad Fan', avatar_url: null, role: 'listener' as const };
const admin = { id: 1, username: 'admin1', display_name: 'Admin', avatar_url: null, role: 'admin' as const };

function report(id: number, changes: Partial<Report> = {}): Report {
  return {
    id,
    song: { id: 31, title: 'Blue Hour', is_published: true, artist: band },
    reporter: fan,
    description: 'The chorus is my song from 2019.',
    status: 'open',
    created_at: '2026-12-10T09:00:00Z',
    handled_by: null,
    handled_at: null,
    ...changes,
  };
}

function list(results: Report[], changes: Partial<moderation.ReportList> = {}) {
  return { count: results.length, next: null, previous: null, results, ...changes };
}

function serve(byStatus: Partial<Record<ReportStatus, Report[]>>) {
  listReports.mockImplementation(async (status) => list(byStatus[status] ?? []));
}

function openAt(path = '/admin/reports') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={paths.adminReports} element={<AdminReportsPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const openList = () => screen.findByRole('list', { name: 'Open reports' });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('admin copyright reports (WBS-3.3, FR-11, UC-22)', () => {
  it('lists open reports with the song, musician, reporter and description', async () => {
    serve({ open: [report(1)] });
    openAt();

    const item = within(await openList()).getByRole('listitem');
    expect(listReports).toHaveBeenCalledWith('open', 1);
    expect(item).toHaveTextContent('Blue Hour by The Blue Band');
    expect(within(item).getByRole('link', { name: 'The Blue Band' })).toHaveAttribute('href', '/musicians/5');
    expect(within(item).getByRole('link', { name: 'Rad Fan' })).toHaveAttribute('href', '/users/12');
    expect(item).toHaveTextContent('10 Dec 2026');
    expect(item).toHaveTextContent('The chorus is my song from 2019.');
    expect(within(item).getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    expect(within(item).getByRole('button', { name: 'Take down' })).toBeInTheDocument();
  });

  it('rejects a report after confirming', async () => {
    serve({ open: [report(1)] });
    rejectReport.mockResolvedValue(report(1, { status: 'rejected' }));
    openAt();

    fireEvent.click(within(await openList()).getByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('dialog', { name: 'Reject this report?' });
    serve({ open: [] });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(await screen.findByText('The report about “Blue Hour” was rejected.')).toBeInTheDocument();
    expect(rejectReport).toHaveBeenCalledWith(1);
    expect(takeDownReport).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText(/No open reports/)).toBeInTheDocument(); // the list was reloaded
  });

  it('warns that a takedown hits all songs and bans the account', async () => {
    serve({ open: [report(1)] });
    takeDownReport.mockResolvedValue(report(1, { status: 'removed' }));
    openAt();

    fireEvent.click(within(await openList()).getByRole('button', { name: 'Take down' }));
    const dialog = screen.getByRole('dialog', { name: 'Take this content down?' });
    expect(dialog).toHaveTextContent('All of The Blue Band’s songs are unpublished');
    expect(dialog).toHaveTextContent('deactivated permanently');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Take down' }));

    expect(await screen.findByText('The Blue Band’s songs were taken down and the account was deactivated.'))
      .toBeInTheDocument();
    expect(takeDownReport).toHaveBeenCalledWith(1);
  });

  it('does nothing when the confirmation is cancelled', async () => {
    serve({ open: [report(1)] });
    openAt();

    fireEvent.click(within(await openList()).getByRole('button', { name: 'Take down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(takeDownReport).not.toHaveBeenCalled();
  });

  it('explains when another admin was faster', async () => {
    serve({ open: [report(1)] });
    rejectReport.mockRejectedValue(new ApiError(409, 'Already handled.', undefined, 'report_already_handled'));
    openAt();

    fireEvent.click(within(await openList()).getByRole('button', { name: 'Reject' }));
    // The other admin's decision is reflected in the next response.
    serve({ open: [] });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reject' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Another admin already handled the report');
    // The notice can render before the reload effect runs. Wait for the
    // refreshed list, then verify that the API was called exactly twice.
    expect(await screen.findByText(/No open reports/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Open reports' })).not.toBeInTheDocument();
    expect(rejectReport).toHaveBeenCalledWith(1);
    expect(listReports).toHaveBeenCalledTimes(2);
    expect(listReports).toHaveBeenLastCalledWith('open', 1);
  });

  it('shows handled reports without actions in their own tab', async () => {
    serve({
      removed: [report(2, { status: 'removed', handled_by: admin, handled_at: '2026-12-11T10:00:00Z' })],
    });
    openAt();

    await screen.findByText(/No open reports/);
    fireEvent.click(screen.getByRole('button', { name: 'Taken down' }));

    const item = within(await screen.findByRole('list', { name: 'Taken down reports' })).getByRole('listitem');
    expect(listReports).toHaveBeenLastCalledWith('removed', 1);
    expect(screen.getByRole('button', { name: 'Taken down' })).toHaveAttribute('aria-pressed', 'true');
    expect(item).toHaveTextContent('Taken down by Admin · 11 Dec 2026');
    expect(within(item).queryByRole('button')).not.toBeInTheDocument();
  });

  it('keeps reports whose reporter deleted their account', async () => {
    serve({ open: [report(1, { reporter: null })] });
    openAt();

    expect(await openList()).toHaveTextContent('Reported by a deleted account');
  });

  it('pages through long lists', async () => {
    listReports.mockResolvedValue(list([report(1)], { count: 45, next: 'next-page' }));
    openAt('/admin/reports?page=2');

    await openList();
    expect(listReports).toHaveBeenCalledWith('open', 2);
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
  });

  it('offers a retry when the list cannot be loaded', async () => {
    listReports.mockRejectedValueOnce(new Error('offline'));
    serve({ open: [report(1)] });
    openAt();

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await openList()).toHaveTextContent('Blue Hour');
  });
});
