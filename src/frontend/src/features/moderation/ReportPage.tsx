// Owner: C (Sudenaz). Report a musician's song for a copyright violation (WBS-3.3, FR-52).
//   /musicians/:musicianId/report, opened from "Report a copyright concern" on the profile.
// The API reports one song, so the page lists the musician's published songs to pick from.

import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { links } from '../../app/paths';
import { catalogueApi } from '../catalogue/api';
import type { Song } from '../catalogue/api';
import { EmptyState, ErrorState, LoadingState } from '../catalogue/shared';
import { useLoad } from '../catalogue/useLoad';
import { getProfile } from '../profiles/api';
import type { Person } from '../profiles/api';
import { DESCRIPTION_MAX, reportFormErrors, submitReport } from './api';
import type { ReportFormErrors } from './api';
import './moderation.css';

/** The catalogue API's largest page. */
const SONG_LIMIT = 100;

type Target = { musician: Person; isMe: boolean; songs: Song[] };

/** The musician and their published songs, or null when there is no such musician. */
async function loadTarget(id: string): Promise<Target | null> {
  const profile = await getProfile(id);
  if (!profile || profile.user.role !== 'musician') return null;
  const page = await catalogueApi.songs({ artist: profile.user.id, pageSize: SONG_LIMIT, ordering: 'title' });
  return {
    musician: profile.user,
    isMe: profile.is_me,
    songs: page.results.filter((song) => song.is_published),
  };
}

const nameOf = (person: Person) => person.display_name || person.username;

export function ReportPage() {
  const { musicianId = '' } = useParams();
  const [state, retry] = useLoad(() => loadTarget(musicianId), musicianId);

  return (
    <section className="page-container cat-page" aria-labelledby="report-title">
      <div className="page-eyebrow"><span className="eyebrow-line" />SAFETY</div>
      <h1 id="report-title" className="page-heading">Report a copyright concern</h1>
      {state.status === 'loading' && <LoadingState label="Loading songs…" />}
      {state.status === 'error' && <ErrorState message="This page could not be loaded." onRetry={retry} />}
      {state.status === 'ready' && <ReportBody target={state.data} />}
    </section>
  );
}

function ReportBody({ target }: { target: Target | null }) {
  if (!target) return <EmptyState>This musician could not be found.</EmptyState>;

  const { musician, isMe, songs } = target;
  const back = (
    <Link className="text-link" to={links.musician(String(musician.id))}>
      Back to {nameOf(musician)}’s profile
    </Link>
  );
  if (isMe) return <><EmptyState>You cannot report your own songs.</EmptyState>{back}</>;
  if (songs.length === 0) {
    return <><EmptyState>{nameOf(musician)} has no published songs to report.</EmptyState>{back}</>;
  }
  return <ReportForm musician={musician} songs={songs} />;
}

function ReportForm({ musician, songs }: { musician: Person; songs: Song[] }) {
  const [songId, setSongId] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<ReportFormErrors>({});
  const [sending, setSending] = useState(false);
  const [sentTitle, setSentTitle] = useState<string | null>(null);

  const name = nameOf(musician);
  const profileUrl = links.musician(String(musician.id));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Quick checks in the browser; the server stays the final judge.
    const text = description.trim();
    const next: ReportFormErrors = {};
    if (!songId) next.song = 'Choose the song you are reporting.';
    if (!text) next.description = 'Describe how this song violates your copyright.';
    else if (text.length > DESCRIPTION_MAX) next.description = `Use at most ${DESCRIPTION_MAX} characters.`;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSending(true);
    try {
      await submitReport(Number(songId), text);
      setSentTitle(songs.find((song) => String(song.id) === songId)?.title ?? '');
    } catch (error) {
      setErrors(reportFormErrors(error));
      setSending(false);
    }
  }

  if (sentTitle !== null) {
    return (
      <div className="report-sent" role="status">
        <h2>Your report was sent</h2>
        <p>An admin will review your report about “{sentTitle}”. Thank you for letting us know.</p>
        <Link className="button button-ghost" to={profileUrl}>Back to {name}’s profile</Link>
      </div>
    );
  }

  return (
    <>
      <p className="page-lede">
        Tell us which of {name}’s songs uses your work without permission. An admin reviews every report.
      </p>
      {errors.form && <p className="auth-banner auth-banner-error" role="alert">{errors.form}</p>}

      <form className="report-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <div className="auth-field">
          <label htmlFor="report-song">Song</label>
          <select
            id="report-song"
            value={songId}
            onChange={(event) => setSongId(event.target.value)}
            aria-invalid={errors.song ? true : undefined}
            aria-describedby={errors.song ? 'report-song-error' : undefined}
          >
            <option value="">Choose a song</option>
            {songs.map((song) => (
              <option key={song.id} value={song.id}>
                {song.album_title ? `${song.title} (${song.album_title})` : song.title}
              </option>
            ))}
          </select>
          {errors.song && <p id="report-song-error" className="auth-field-error">{errors.song}</p>}
        </div>

        <div className="auth-field">
          <label htmlFor="report-description">What is the problem?</label>
          <textarea
            id="report-description"
            rows={6}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Which of your works does it use, and where was your original published?"
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={errors.description ? 'report-description-error' : undefined}
          />
          <span className="report-count" aria-hidden="true">{description.trim().length}/{DESCRIPTION_MAX}</span>
          {errors.description && (
            <p id="report-description-error" className="auth-field-error">{errors.description}</p>
          )}
        </div>

        <div className="report-actions">
          <button type="submit" className="button button-primary" disabled={sending}>
            {sending ? 'Sending…' : 'Send report'}
          </button>
          <Link className="button button-ghost" to={profileUrl}>Cancel</Link>
        </div>
      </form>
    </>
  );
}
