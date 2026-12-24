import { parseInviteLink } from '@/utils/invite-link';

describe('parseInviteLink', () => {
  it.each([
    ['interlude://room/r1', { roomId: 'r1' }],
    ['interlude://room/r4?invite=abc123', { roomId: 'r4', inviteToken: 'abc123' }],
    ['interlude:///room/r4?invite=abc123', { roomId: 'r4', inviteToken: 'abc123' }],
    ['/room/r4?invite=abc123', { roomId: 'r4', inviteToken: 'abc123' }],
    ['room/r1', { roomId: 'r1' }],
    ['interlude://room/r1/', { roomId: 'r1' }],
    ['interlude://room/r4?x=1&invite=a%2Fb', { roomId: 'r4', inviteToken: 'a/b' }],
    ['interlude://room/r1?invite=', { roomId: 'r1' }],
  ])('reads %s', (url, expected) => {
    expect(parseInviteLink(url)).toEqual(expected);
  });

  it.each([
    '',
    '/',
    'interlude://room',
    'interlude://room/',
    'interlude://room/create',
    'interlude://room/r1/extra',
    'interlude://user/u1',
    'mobile://room/r1',
    'https://example.com/room/r1',
    'interlude://room/r1?invite=%E0%A4%A',
  ])('rejects "%s"', (url) => {
    expect(parseInviteLink(url)).toBeNull();
  });
});

describe('app scheme', () => {
  it('matches the scheme of the invite links', () => {
    expect(require('../../app.json').expo.scheme).toBe('interlude');
  });
});
