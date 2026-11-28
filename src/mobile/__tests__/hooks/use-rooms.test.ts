import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useRooms } from '@/hooks/use-rooms';
import { roomService } from '@/services';
import type { Room } from '@/types/models';
import { deferred } from '../helpers/deferred';
import { makeRoom } from '../helpers/fixtures';

jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  roomService: { listRooms: jest.fn(), createRoom: jest.fn() },
}));

const svc = roomService as jest.Mocked<typeof roomService>;
const ERROR = 'Could not load rooms. Please try again.';
const first = [makeRoom()];
const second = [makeRoom({ id: 'r2', name: 'Indie Friday' })];

const renderLoaded = async () => {
  svc.listRooms.mockResolvedValueOnce(first);
  const hook = await renderHook(() => useRooms());
  await waitFor(() => expect(hook.result.current.rooms).toEqual(first));
  return hook;
};

describe('useRooms', () => {
  it('loads the rooms', async () => {
    const d = deferred<Room[]>();
    svc.listRooms.mockReturnValue(d.promise);
    const { result } = await renderHook(() => useRooms());
    expect(result.current.loading).toBe(true);
    expect(result.current.rooms).toBeNull();
    await act(async () => {
      d.resolve(first);
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.rooms).toEqual(first);
    expect(result.current.error).toBeNull();
  });

  it('exposes an error when loading fails', async () => {
    svc.listRooms.mockRejectedValue(new Error('x'));
    const { result } = await renderHook(() => useRooms());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.rooms).toBeNull();
    expect(result.current.error).toBe(ERROR);
  });

  it('retries after a failure', async () => {
    svc.listRooms.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(first);
    const { result } = await renderHook(() => useRooms());
    await waitFor(() => expect(result.current.error).toBe(ERROR));
    await act(async () => {
      await result.current.retry();
    });
    expect(result.current.rooms).toEqual(first);
    expect(result.current.error).toBeNull();
  });

  it('flags refreshing during a pull to refresh', async () => {
    const { result } = await renderLoaded();
    const d = deferred<Room[]>();
    svc.listRooms.mockReturnValueOnce(d.promise);
    await act(async () => {
      result.current.refresh();
    });
    expect(result.current.refreshing).toBe(true);
    expect(result.current.rooms).toEqual(first);
    await act(async () => {
      d.resolve(second);
    });
    expect(result.current.refreshing).toBe(false);
    expect(result.current.rooms).toEqual(second);
  });

  it('keeps the rooms when a refresh fails', async () => {
    const { result } = await renderLoaded();
    svc.listRooms.mockRejectedValueOnce(new Error('x'));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.rooms).toEqual(first);
    expect(result.current.refreshing).toBe(false);
    expect(result.current.error).toBe(ERROR);
  });

  it('revalidates silently', async () => {
    const { result } = await renderLoaded();
    const d = deferred<Room[]>();
    svc.listRooms.mockReturnValueOnce(d.promise);
    await act(async () => {
      result.current.revalidate();
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.refreshing).toBe(false);
    await act(async () => {
      d.resolve(second);
    });
    expect(result.current.rooms).toEqual(second);
  });

  it('ignores a failed revalidation', async () => {
    const { result } = await renderLoaded();
    svc.listRooms.mockRejectedValueOnce(new Error('x'));
    await act(async () => {
      await result.current.revalidate();
    });
    expect(result.current.rooms).toEqual(first);
    expect(result.current.error).toBeNull();
  });

  it('ignores an outdated answer', async () => {
    const { result } = await renderLoaded();
    const slow = deferred<Room[]>();
    const fast = deferred<Room[]>();
    svc.listRooms.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);
    await act(async () => {
      result.current.refresh();
      result.current.revalidate();
    });
    await act(async () => {
      fast.resolve(second);
    });
    await act(async () => {
      slow.resolve(first);
    });
    expect(result.current.rooms).toEqual(second);
    expect(result.current.refreshing).toBe(false);
  });

  it('creates a room and returns it', async () => {
    const { result } = await renderLoaded();
    const created = makeRoom({ id: 'r9' });
    svc.createRoom.mockResolvedValue(created);
    const input = { name: 'New', visibility: 'private' as const, autoApprove: false };
    let returned: Room | undefined;
    await act(async () => {
      returned = await result.current.create(input);
    });
    expect(svc.createRoom).toHaveBeenCalledWith(input);
    expect(returned).toEqual(created);
  });

  it('passes a creation error to the caller', async () => {
    const { result } = await renderLoaded();
    svc.createRoom.mockRejectedValue(new Error('nope'));
    await expect(
      result.current.create({ name: 'New', visibility: 'public', autoApprove: true }),
    ).rejects.toThrow('nope');
  });
});