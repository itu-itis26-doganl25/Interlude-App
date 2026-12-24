import { redirectSystemPath } from '@/app/+native-intent';
import { peekPendingInvite, takePendingInvite } from '@/stores/pending-invite';

beforeEach(() => {
  takePendingInvite();
});

describe('redirectSystemPath', () => {
  it.each([true, false])('remembers a room link (initial: %s)', (initial) => {
    const path = 'interlude://room/r4?invite=abc';
    expect(redirectSystemPath({ path, initial })).toBe(path);
    expect(peekPendingInvite()).toEqual({ roomId: 'r4', inviteToken: 'abc' });
  });

  it('leaves other links alone', () => {
    expect(redirectSystemPath({ path: '/library', initial: true })).toBe('/library');
    expect(peekPendingInvite()).toBeNull();
  });

  it('never throws on a broken link', () => {
    const path = 'interlude://room/r1?invite=%E0%A4%A';
    expect(redirectSystemPath({ path, initial: true })).toBe(path);
    expect(peekPendingInvite()).toBeNull();
  });
});
