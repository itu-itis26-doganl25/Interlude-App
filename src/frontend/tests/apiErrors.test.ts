import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api/client';

function mockResponse(payload: unknown, status: number) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('API error conventions (WBS-1.6)', () => {
  it('preserves the stable error code and message', async () => {
    mockResponse({
      error: {
        code: 'room_private',
        message: 'This room requires an invitation.',
      },
    }, 404);

    await expect(api.get('/rooms/42/')).rejects.toMatchObject({
      status: 404,
      code: 'room_private',
      message: 'This room requires an invitation.',
    });
  });

  it('supports room capacity errors', async () => {
    mockResponse({
      error: {
        code: 'room_full',
        message: 'Room is full.',
      },
    }, 409);

    await expect(api.post('/rooms/42/join/', {}))
      .rejects.toMatchObject({
        status: 409,
        code: 'room_full',
        message: 'Room is full.',
      });
  });

  it('supports validation errors', async () => {
    mockResponse({
      error: {
        code: 'validation_error',
        message: 'name: This field is required.',
      },
    }, 400);

    await expect(api.post('/playlists/', {}))
      .rejects.toMatchObject({
        status: 400,
        code: 'validation_error',
        message: 'name: This field is required.',
      });
  });

  it('remains compatible with legacy DRF errors', async () => {
    mockResponse({
      detail: 'Permission denied.',
    }, 403);

    await expect(api.get('/protected/'))
      .rejects.toMatchObject({
        status: 403,
        message: 'Permission denied.',
        code: undefined,
      });
  });

  it('handles an unexpected error payload', async () => {
    mockResponse({ unexpected: true }, 500);

    await expect(api.get('/example/'))
      .rejects.toMatchObject({
        status: 500,
        message: 'Request failed (500)',
      });
  });

  it('preserves the original response details', async () => {
    const payload = {
      error: {
        code: 'not_found',
        message: 'Not found.',
      },
    };

    mockResponse(payload, 404);

    try {
      await api.get('/example/');
      throw new Error('Expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        details: payload,
      });
    }
  });

  it('does not change successful responses', async () => {
    mockResponse({ id: 42 }, 200);

    await expect(api.get('/example/'))
      .resolves.toEqual({ id: 42 });
  });
});
