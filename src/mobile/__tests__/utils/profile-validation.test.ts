import { isSafeLink, normalizeLinkUrl, validateProfileForm } from '@/utils/profile-validation';

const NAME_ERROR = 'Display name must be 2–40 characters.';
const BIO_ERROR = 'Bio can be at most 160 characters.';
const LABEL_ERROR = 'Enter a name of 1–30 characters.';
const URL_ERROR = 'Enter a valid web address (http or https).';
const DUPLICATE_ERROR = 'This address is already added.';

const UNSAFE = [
  'javascript:alert(1)',
  'javascript://%0aalert(1)',
  'data:text/html,hello',
  'file:///etc/passwd',
  'tel:+905551112233',
  'mailto:me@example.com',
  'interlude://room/r1',
  'ftp://example.com',
  // Looks like one site, opens another.
  'https://instagram.com@evil.example',
];

describe('normalizeLinkUrl', () => {
  it.each([
    ['https://instagram.com/nova', 'https://instagram.com/nova'],
    ['http://example.com', 'http://example.com'],
    ['  instagram.com/nova  ', 'https://instagram.com/nova'],
    ['example.com:8080/music', 'https://example.com:8080/music'],
    ['example.com/@nova?tab=1', 'https://example.com/@nova?tab=1'],
  ])('accepts %s', (input, expected) => {
    expect(normalizeLinkUrl(input)).toBe(expected);
  });

  it.each([...UNSAFE, '', '   ', 'hello', 'exa mple.com', 'https://', 'https:// example.com'])(
    'rejects "%s"',
    (input) => {
      expect(normalizeLinkUrl(input)).toBeNull();
    },
  );
});

describe('isSafeLink', () => {
  it('allows web addresses', () => {
    expect(isSafeLink('https://example.com')).toBe(true);
    expect(isSafeLink('http://example.com/a')).toBe(true);
  });

  it.each([...UNSAFE, 'example.com'])('does not allow "%s"', (url) => {
    expect(isSafeLink(url)).toBe(false);
  });
});

describe('validateProfileForm', () => {
  const form = (o: Partial<Parameters<typeof validateProfileForm>[0]> = {}) => ({
    displayName: 'Nova Wave',
    bio: 'Producer.',
    links: [{ label: 'Website', url: 'https://example.com' }],
    ...o,
  });
  const check = (o: Partial<Parameters<typeof validateProfileForm>[0]> = {}) =>
    validateProfileForm(form(o));

  it('returns cleaned values when everything is valid', () => {
    const result = check({
      displayName: '  Nova  ',
      bio: '  Producer.  ',
      links: [{ label: ' Instagram ', url: ' instagram.com/nova ' }],
    });
    expect(result.values).toEqual({
      displayName: 'Nova',
      bio: 'Producer.',
      links: [{ label: 'Instagram', url: 'https://instagram.com/nova' }],
    });
    expect(result.errors).toEqual({ links: [{}] });
  });

  it('turns an empty bio into null', () => {
    expect(check({ bio: '   ' }).values?.bio).toBeNull();
  });

  it.each([
    ['a', false],
    ['  a  ', false],
    ['ab', true],
    ['a'.repeat(40), true],
    ['a'.repeat(41), false],
  ])('checks the display name length (%s)', (displayName, valid) => {
    const result = check({ displayName });
    expect(result.errors.displayName).toBe(valid ? undefined : NAME_ERROR);
    expect(result.values === null).toBe(!valid);
  });

  it('limits the bio to 160 characters', () => {
    expect(check({ bio: 'a'.repeat(160) }).errors.bio).toBeUndefined();
    const tooLong = check({ bio: 'a'.repeat(161) });
    expect(tooLong.errors.bio).toBe(BIO_ERROR);
    expect(tooLong.values).toBeNull();
  });

  it('reports each link’s problems at its own position', () => {
    const result = check({
      links: [
        { label: 'Good', url: 'https://example.com' },
        { label: '  ', url: 'javascript:alert(1)' },
        { label: 'a'.repeat(31), url: 'example.org' },
      ],
    });
    expect(result.errors.links).toEqual([
      {},
      { label: LABEL_ERROR, url: URL_ERROR },
      { label: LABEL_ERROR },
    ]);
    expect(result.values).toBeNull();
  });

  it('does not accept the same address twice', () => {
    const result = check({
      links: [
        { label: 'One', url: 'https://example.com/a' },
        { label: 'Two', url: 'example.com/a' },
      ],
    });
    expect(result.errors.links).toEqual([{}, { url: DUPLICATE_ERROR }]);
    expect(result.values).toBeNull();
  });
});
