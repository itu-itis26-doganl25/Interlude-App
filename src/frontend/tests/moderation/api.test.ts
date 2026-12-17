import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/lib/api/client';
import {
  isAlreadyHandled, listReports, rejectReport, reportFormErrors, submitReport, takeDownReport,
} from '../../src/features/moderation/api';

function mockFetch(payload: unknown, status = 200) {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function request(fetchMock: ReturnType<typeof mockFetch>) {
  const [input, init] = fetchMock.mock.calls[0];
  return { url: new URL(String(input), 'http://test'), init: init as RequestInit };
}

const validationError = (fields: Record<string, string[]>) => new ApiError(400, 'Invalid input.', {
  error: { code: 'validation_error', message: 'Invalid input.', fields },
}, 'validation_error');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('moderation api', () => {
  it('sends a report for one song', async () => {
    const fetchMock = mockFetch({ id: 1, song: 31, description: 'My melody', status: 'open', created_at: '' }, 201);
    await submitReport(31, 'My melody');

    const { url, init } = request(fetchMock);
    expect(url.pathname).toBe('/api/reports/');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ song: 31, description: 'My melody' });
  });

  it('lists reports by status and page', async () => {
    const fetchMock = mockFetch({ count: 0, next: null, previous: null, results: [] });
    await listReports('removed', 2);

    const { url } = request(fetchMock);
    expect(url.pathname).toBe('/api/reports/');
    expect(url.searchParams.get('status')).toBe('removed');
    expect(url.searchParams.get('page')).toBe('2');
  });

  it.each([
    ['reject', rejectReport, '/api/reports/4/reject/'],
    ['take down', takeDownReport, '/api/reports/4/remove/'],
  ])('can %s a report', async (_, call, path) => {
    const fetchMock = mockFetch({});
    await call(4);

    const { url, init } = request(fetchMock);
    expect(url.pathname).toBe(path);
    expect(init.method).toBe('POST');
  });

  it('recognises a report another admin already handled', () => {
    expect(isAlreadyHandled(new ApiError(409, 'Already handled', undefined, 'report_already_handled'))).toBe(true);
    expect(isAlreadyHandled(new ApiError(403, 'Forbidden'))).toBe(false);
    expect(isAlreadyHandled(new Error('offline'))).toBe(false);
  });

  it('puts server messages under the right field', () => {
    expect(reportFormErrors(validationError({ song: ['You have already reported this song.'] })))
      .toEqual({ song: 'You have already reported this song.' });
    expect(reportFormErrors(validationError({ description: ['Describe how this song violates your copyright.'] })))
      .toEqual({ description: 'Describe how this song violates your copyright.' });
    expect(reportFormErrors(new Error('offline')))
      .toEqual({ form: 'Your report could not be sent. Please try again.' });
  });
});
