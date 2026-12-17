import { toId, toUser } from '@/services/api/adapters';

const dto = {
  id: 7,
  username: 'ayse',
  email: 'ayse@test.com',
  role: 'musician',
  display_name: 'Ayşe',
  avatar_url: 'https://cdn.test/a.jpg',
  created_at: '2026-12-01T10:00:00+03:00',
};

describe('toId', () => {
  it('turns a numeric id into a string', () => {
    expect(toId(7)).toBe('7');
  });
});

describe('toUser', () => {
  it('maps the server user to the app user', () => {
    expect(toUser(dto)).toEqual({
      id: '7',
      email: 'ayse@test.com',
      displayName: 'Ayşe',
      avatarUrl: 'https://cdn.test/a.jpg',
      role: 'musician',
      createdAt: '2026-12-01T10:00:00+03:00',
    });
  });

  it('shows the username when there is no display name', () => {
    expect(toUser({ ...dto, display_name: '' }).displayName).toBe('ayse');
  });

  it('keeps a missing avatar as null', () => {
    expect(toUser({ ...dto, avatar_url: null }).avatarUrl).toBeNull();
  });

  it('treats any role other than musician as listener', () => {
    expect(toUser({ ...dto, role: 'admin' }).role).toBe('listener');
  });
});
