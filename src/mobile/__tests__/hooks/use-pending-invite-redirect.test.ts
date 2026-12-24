import { renderHook } from '@testing-library/react-native';
import { usePendingInviteRedirect } from '@/hooks/use-pending-invite-redirect';
import { peekPendingInvite, setPendingInvite, takePendingInvite } from '@/stores/pending-invite';
import { mockUseAuth } from '../helpers/auth';
import { mockRouter } from '../helpers/mockRouter';

jest.mock('@/providers/AuthProvider');

beforeEach(() => {
  takePendingInvite();
});

async function through(...statuses: string[]) {
  mockUseAuth({ status: statuses[0] });
  const hook = await renderHook(() => usePendingInviteRedirect());
  for (const status of statuses.slice(1)) {
    mockUseAuth({ status });
    await hook.rerender(undefined);
  }
  return hook;
}

describe('usePendingInviteRedirect', () => {
  it('opens the pending room once after signing in', async () => {
    setPendingInvite({ roomId: 'r4', inviteToken: 'abc' });
    const hook = await through('unauthenticated', 'authenticated');
    await hook.rerender(undefined);
    expect(mockRouter.push.mock.calls).toEqual([
      [{ pathname: '/room/[id]', params: { id: 'r4', invite: 'abc' } }],
    ]);
    expect(peekPendingInvite()).toBeNull();
  });

  it('works after the session check found nobody', async () => {
    setPendingInvite({ roomId: 'r1' });
    await through('loading', 'unauthenticated', 'authenticated');
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/room/[id]',
      params: { id: 'r1' },
    });
  });

  it('leaves the link to the router when a session is restored', async () => {
    setPendingInvite({ roomId: 'r1' });
    await through('loading', 'authenticated');
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('does nothing without a pending invite', async () => {
    await through('unauthenticated', 'authenticated');
    expect(mockRouter.push).not.toHaveBeenCalled();
  });
});
