import { act, renderHook } from '@testing-library/react-native';
import { useCreateRoom } from '@/hooks/use-create-room';
import { RoomError, roomService } from '@/services';
import type { Room } from '@/types/models';
import { deferred } from '../helpers/deferred';
import { makeRoom } from '../helpers/fixtures';

jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  roomService: { createRoom: jest.fn() },
}));

const svc = roomService as jest.Mocked<typeof roomService>;
const NAME_ERROR = 'Room name must be at least 3 characters.';
const FORM_ERROR = 'Could not create the room. Please try again.';
const input = { name: 'Sunday Jazz', visibility: 'private' as const, autoApprove: false };
const created = makeRoom({ id: 'r9', name: 'Sunday Jazz' });

const setup = async () => (await renderHook(() => useCreateRoom())).result;
type Result = Awaited<ReturnType<typeof setup>>;

const submit = async (result: Result, value: Parameters<Result['current']['submit']>[0] = input) => {
  let room: Room | null = null;
  await act(async () => {
    room = await result.current.submit(value);
  });
  return room as Room | null;
};

beforeEach(() => {
  svc.createRoom.mockResolvedValue(created);
});

describe('useCreateRoom', () => {
  it('starts idle without errors', async () => {
    const result = await setup();
    expect(result.current.submitting).toBe(false);
    expect(result.current.nameError).toBeNull();
    expect(result.current.formError).toBeNull();
  });

  it('sends the input and returns the new room', async () => {
    const result = await setup();
    await expect(submit(result)).resolves.toEqual(created);
    expect(svc.createRoom).toHaveBeenCalledWith(input);
  });

  it('trims the name before sending it', async () => {
    const result = await setup();
    await submit(result, { ...input, name: '  Sunday Jazz  ' });
    expect(svc.createRoom).toHaveBeenCalledWith(input);
  });

  it('always sends auto-approve on for a public room', async () => {
    const result = await setup();
    await submit(result, { name: 'Sunday Jazz', visibility: 'public', autoApprove: false });
    expect(svc.createRoom).toHaveBeenCalledWith({
      name: 'Sunday Jazz',
      visibility: 'public',
      autoApprove: true,
    });
  });

  it.each(['', 'ab', '   ab   '])('rejects the short name "%s" without a request', async (name) => {
    const result = await setup();
    await expect(submit(result, { ...input, name })).resolves.toBeNull();
    expect(result.current.nameError).toBe(NAME_ERROR);
    expect(svc.createRoom).not.toHaveBeenCalled();
  });

  it('clears the name error on request', async () => {
    const result = await setup();
    await submit(result, { ...input, name: 'ab' });
    await act(async () => {
      result.current.clearNameError();
    });
    expect(result.current.nameError).toBeNull();
  });

  it('is submitting while the request runs', async () => {
    const d = deferred<Room>();
    svc.createRoom.mockReturnValue(d.promise);
    const result = await setup();
    await act(async () => {
      result.current.submit(input);
    });
    expect(result.current.submitting).toBe(true);
    await act(async () => {
      d.resolve(created);
    });
    expect(result.current.submitting).toBe(false);
  });

  it('ignores a second submit while one is running', async () => {
    const d = deferred<Room>();
    svc.createRoom.mockReturnValue(d.promise);
    const result = await setup();
    let second: Promise<Room | null> | undefined;
    await act(async () => {
      result.current.submit(input);
      second = result.current.submit(input);
    });
    await expect(second).resolves.toBeNull();
    expect(svc.createRoom).toHaveBeenCalledTimes(1);
    await act(async () => {
      d.resolve(created);
    });
  });

  it('shows an invalid name from the service on the name field', async () => {
    svc.createRoom.mockRejectedValue(new RoomError('invalid_name', 'That name is not allowed.'));
    const result = await setup();
    await expect(submit(result)).resolves.toBeNull();
    expect(result.current.nameError).toBe('That name is not allowed.');
    expect(result.current.formError).toBeNull();
    expect(result.current.submitting).toBe(false);
  });

  it('shows a form error for any other failure', async () => {
    svc.createRoom.mockRejectedValue(new Error('network'));
    const result = await setup();
    await expect(submit(result)).resolves.toBeNull();
    expect(result.current.formError).toBe(FORM_ERROR);
    expect(result.current.nameError).toBeNull();
    expect(result.current.submitting).toBe(false);
  });

  it('clears old errors on the next successful submit', async () => {
    svc.createRoom.mockRejectedValueOnce(new Error('network'));
    const result = await setup();
    await submit(result);
    await submit(result);
    expect(result.current.formError).toBeNull();
    expect(result.current.nameError).toBeNull();
  });
});