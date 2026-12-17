// Owner: C (Sudenaz). Copyright report calls for the web app (WBS-3.3, FR-11, FR-52, UC-22).
// Backend: /api/reports/; the rules are in src/backend/apps/moderation/README.md.

import { api, ApiError } from '../../lib/api/client';
import { getFieldErrors } from '../auth/api';
import type { Person } from '../profiles/api';

export type ReportStatus = 'open' | 'removed' | 'rejected';

/** A report as admins see it (ReportSerializer). */
export type Report = {
  id: number;
  song: { id: number; title: string; is_published: boolean; artist: Person };
  /** null once the reporter has deleted their account; the report itself stays. */
  reporter: Person | null;
  description: string;
  status: ReportStatus;
  created_at: string;
  handled_by: Person | null;
  handled_at: string | null;
};

/** What POST /reports/ answers the reporter (ReportCreateSerializer). */
export type SubmittedReport = {
  id: number;
  song: number;
  description: string;
  status: ReportStatus;
  created_at: string;
};

export type ReportList = {
  count: number;
  next: string | null;
  previous: string | null;
  results: Report[];
};

/** CopyrightReport.description's limit on the server. */
export const DESCRIPTION_MAX = 1000;

/** The backend's default page size (REST_FRAMEWORK PAGE_SIZE). */
export const REPORTS_PER_PAGE = 20;

export function submitReport(song: number, description: string): Promise<SubmittedReport> {
  return api.post<SubmittedReport>('reports/', { song, description });
}

/** Admins only; newest first. */
export function listReports(status: ReportStatus, page = 1): Promise<ReportList> {
  return api.get<ReportList>('reports/', { query: { status, page } });
}

/** No violation: the report is closed and nothing else changes. */
export function rejectReport(id: number): Promise<Report> {
  return api.post<Report>(`reports/${id}/reject/`);
}

/** Takedown: unpublishes all of the uploader's songs and deactivates them for good. */
export function takeDownReport(id: number): Promise<Report> {
  return api.post<Report>(`reports/${id}/remove/`);
}

/** Another admin handled the report first (409 report_already_handled). */
export function isAlreadyHandled(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

export type ReportFormErrors = { song?: string; description?: string; form?: string };

/** The server's answer for the report form, as messages under each field. */
export function reportFormErrors(error: unknown): ReportFormErrors {
  const fields = getFieldErrors(error);
  if (fields) {
    const result: ReportFormErrors = {};
    if (fields.song?.length) result.song = fields.song[0];
    if (fields.description?.length) result.description = fields.description[0];
    if (fields.non_field_errors?.length) result.form = fields.non_field_errors[0];
    if (Object.keys(result).length > 0) return result;
  }
  if (error instanceof ApiError && error.status === 401) {
    return { form: 'Please sign in again to send a report.' };
  }
  return { form: 'Your report could not be sent. Please try again.' };
}
