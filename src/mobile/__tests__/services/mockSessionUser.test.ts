import { getMockSessionUser, setMockSessionUser } from '@/services/authService';
import { makeUser } from '../helpers/fixtures';

describe('the signed-in user in the mock parts', () => {
  afterEach(() => setMockSessionUser(null));

  it('is the one the app signed in with', () => {
    const me = makeUser({ id: '7', displayName: 'Ada' });
    setMockSessionUser(me);
    expect(getMockSessionUser()).toBe(me);
  });

  it('is nobody after signing out', () => {
    setMockSessionUser(null);
    expect(getMockSessionUser()).toBeNull();
  });
});
