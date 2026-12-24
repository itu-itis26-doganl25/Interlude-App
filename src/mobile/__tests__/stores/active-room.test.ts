import { claimActiveRoom, getActiveRoom } from '@/stores/active-room';

const entry = (roomId: string) => ({ roomId, leaveNote: () => null, release: jest.fn() });

describe('active room', () => {
  it('is empty until a room claims it, and empty again after', () => {
    expect(getActiveRoom()).toBeNull();
    const room = entry('r1');
    const unclaim = claimActiveRoom(room);
    expect(getActiveRoom()).toBe(room);
    unclaim();
    expect(getActiveRoom()).toBeNull();
  });

  it('is not cleared by an older claim', () => {
    const unclaimOld = claimActiveRoom(entry('r1'));
    const newer = entry('r2');
    const unclaimNew = claimActiveRoom(newer);
    unclaimOld();
    expect(getActiveRoom()).toBe(newer);
    unclaimNew();
  });
});
