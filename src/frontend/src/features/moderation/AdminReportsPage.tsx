// Owner: C (Sudenaz). Admins review copyright reports (WBS-3.3, FR-11, UC-22).
//   /admin/reports                    open reports, newest first
//   /admin/reports?status=removed&page=2

import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { links } from '../../app/paths';
import { EmptyState, ErrorState, LoadingState, Pager } from '../catalogue/shared';
import { useLoad } from '../catalogue/useLoad';
import { ConfirmDialog } from '../playlists/PlaylistDialogs';
import { profileLink } from '../profiles/profileLink';
import type { Person } from '../profiles/api';
import {
  isAlreadyHandled, listReports, rejectReport, REPORTS_PER_PAGE, takeDownReport,
} from './api';
import type { Report, ReportStatus } from './api';
import './moderation.css';

const TABS: { status: ReportStatus; label: string; empty: string }[] = [
  { status: 'open', label: 'Open', empty: 'No open reports. Nothing to review right now.' },
  { status: 'removed', label: 'Taken down', empty: 'No content has been taken down yet.' },
  { status: 'rejected', label: 'Rejected', empty: 'No reports have been rejected yet.' },
];

type Action = 'reject' | 'remove';
type Notice = { kind: 'success' | 'error'; text: string };

const nameOf = (person: Person) => person.display_name || person.username;

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const formatDate = (iso: string) => dateFormat.format(new Date(iso));

function parseStatus(value: string | null): ReportStatus {
  return TABS.some((tab) => tab.status === value) ? (value as ReportStatus) : 'open';
}

export function AdminReportsPage() {
  const [params, setParams] = useSearchParams();
  const status = parseStatus(params.get('status'));
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [state, reload] = useLoad(() => listReports(status, page), `${status}:${page}`);
  const [pending, setPending] = useState<{ report: Report; action: Action } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  function showTab(next: ReportStatus) {
    setNotice(null);
    setParams(next === 'open' ? {} : { status: next });
  }

  function showPage(next: number) {
    setParams({ ...(status === 'open' ? {} : { status }), page: String(next) });
  }

  /** Never throws: every outcome ends in a notice above the list and a fresh list. */
  async function handle(report: Report, action: Action) {
    const title = `“${report.song.title}”`;
    try {
      if (action === 'reject') {
        await rejectReport(report.id);
        setNotice({ kind: 'success', text: `The report about ${title} was rejected.` });
      } else {
        await takeDownReport(report.id);
        setNotice({
          kind: 'success',
          text: `${nameOf(report.song.artist)}’s songs were taken down and the account was deactivated.`,
        });
      }
    } catch (error) {
      setNotice({
        kind: 'error',
        text: isAlreadyHandled(error)
          ? `Another admin already handled the report about ${title}. The list is up to date now.`
          : `The report about ${title} could not be handled. Please try again.`,
      });
    }
    setPending(null);
    reload();
  }

  const tab = TABS.find((item) => item.status === status) ?? TABS[0];

  return (
    <section className="page-container cat-page" aria-labelledby="reports-title">
      <div className="page-eyebrow"><span className="eyebrow-line" />ADMIN</div>
      <h1 id="reports-title" className="page-heading">Copyright reports</h1>
      <p className="page-lede">
        Review what listeners reported. Taking a report down unpublishes all of the musician’s songs and
        deactivates their account permanently.
      </p>

      <nav className="report-tabs" aria-label="Report status">
        {TABS.map((item) => (
          <button key={item.status} type="button" className="report-tab"
            aria-pressed={item.status === status} onClick={() => showTab(item.status)}>
            {item.label}
          </button>
        ))}
      </nav>

      {notice && (
        <p className={`auth-banner auth-banner-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      {state.status === 'loading' && <LoadingState label="Loading reports…" />}
      {state.status === 'error' && <ErrorState message="The reports could not be loaded." onRetry={reload} />}
      {state.status === 'ready' && state.data.results.length === 0 && <EmptyState>{tab.empty}</EmptyState>}
      {state.status === 'ready' && state.data.results.length > 0 && (
        <>
          <ul className="report-list" aria-label={`${tab.label} reports`}>
            {state.data.results.map((report) => (
              <ReportItem key={report.id} report={report}
                onAction={(action) => setPending({ report, action })} />
            ))}
          </ul>
          <Pager page={page} hasPrevious={Boolean(state.data.previous)} hasNext={Boolean(state.data.next)}
            total={Math.max(1, Math.ceil(state.data.count / REPORTS_PER_PAGE))} onPage={showPage} />
        </>
      )}

      {pending?.action === 'reject' && (
        <ConfirmDialog
          title="Reject this report?"
          message={`The report about “${pending.report.song.title}” is closed and nothing else changes.`}
          confirmLabel="Reject"
          busyLabel="Rejecting…"
          onConfirm={() => handle(pending.report, 'reject')}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.action === 'remove' && (
        <ConfirmDialog
          title="Take this content down?"
          message={
            `All of ${nameOf(pending.report.song.artist)}’s songs are unpublished, not only `
            + `“${pending.report.song.title}”, and their account is deactivated permanently. `
            + 'This cannot be undone.'
          }
          confirmLabel="Take down"
          busyLabel="Taking down…"
          onConfirm={() => handle(pending.report, 'remove')}
          onClose={() => setPending(null)}
        />
      )}
    </section>
  );
}

function ReportItem({ report, onAction }: { report: Report; onAction: (action: Action) => void }) {
  const { song, reporter, handled_by: handledBy } = report;
  return (
    <li className="report-item">
      <div className="report-item-main">
        <p className="report-item-title">
          <strong>{song.title}</strong>
          {' by '}
          <Link to={links.musician(String(song.artist.id))}>{nameOf(song.artist)}</Link>
        </p>
        <p className="report-item-meta">
          Reported by {reporter ? <Link to={profileLink(reporter)}>{nameOf(reporter)}</Link> : 'a deleted account'}
          {' · '}{formatDate(report.created_at)}
        </p>
        <p className="report-item-description">{report.description}</p>
        {report.status !== 'open' && report.handled_at && (
          <p className="report-item-meta">
            {report.status === 'removed' ? 'Taken down' : 'Rejected'} by {handledBy ? nameOf(handledBy) : 'a deleted admin'}
            {' · '}{formatDate(report.handled_at)}
          </p>
        )}
      </div>
      {report.status === 'open' && (
        <div className="report-item-actions">
          <button type="button" className="button button-ghost" onClick={() => onAction('reject')}>Reject</button>
          <button type="button" className="button report-danger" onClick={() => onAction('remove')}>Take down</button>
        </div>
      )}
    </li>
  );
}
