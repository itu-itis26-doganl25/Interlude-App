import {
  clearPendingInvite,
  peekPendingInvite,
  setPendingInvite,
  takePendingInvite,
} from '@/stores/pending-invite';

beforeEach(() => {
  takePendingInvite();
});

describe('pending invite', () => {
  it('starts empty', () => {
    expect(peekPendingInvite()).toBeNull();
  });

  it('keeps only the latest invite', () => {
    setPendingInvite({ roomId: 'r1' });
    setPendingInvite({ roomId: 'r4', inviteToken: 'abc' });
    expect(peekPendingInvite()).toEqual({ roomId: 'r4', inviteToken: 'abc' });
  });

  it('is removed when taken', () => {
    setPendingInvite({ roomId: 'r1' });
    expect(takePendingInvite()).toEqual({ roomId: 'r1' });
    expect(takePendingInvite()).toBeNull();
  });

  it('is cleared only for the matching room', () => {
    setPendingInvite({ roomId: 'r1' });
    clearPendingInvite('r2');
    expect(peekPendingInvite()).toEqual({ roomId: 'r1' });
    clearPendingInvite('r1');
    expect(peekPendingInvite()).toBeNull();
  });
});
