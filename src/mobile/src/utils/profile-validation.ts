import type { ProfileLink } from '@/services/userService';

export const PROFILE_LIMITS = {
  nameMin: 2,
  nameMax: 40,
  bioMax: 160,
  links: 5,
  linkLabelMax: 30,
} as const;

const WEB_SCHEME = /^https?:\/\//i;
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
/**
 * A dotted host name with an optional port. "@" is refused because it hides the real
 * site (https://instagram.com@evil.example), and so is "\".
 */
const HOST = /^(?:[^\s.:@\\]+\.)+[^\s.:@\\]{2,}(?::\d{1,5})?$/;

/** Only these may be shown and opened: other schemes could start something else on the device. */
export function isSafeLink(url: string): boolean {
  if (!WEB_SCHEME.test(url) || /\s/.test(url)) return false;
  const [host] = url.replace(WEB_SCHEME, '').split(/[/?#]/);
  return HOST.test(host);
}

/** The address to save, with https added when no scheme is typed; null when it is not allowed. */
export function normalizeLinkUrl(input: string): string | null {
  const trimmed = input.trim();
  const url = ANY_SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`;
  return isSafeLink(url) ? url : null;
}

export interface ProfileForm {
  displayName: string;
  bio: string;
  links: ProfileLink[];
}

export interface LinkErrors {
  label?: string;
  url?: string;
}

export interface ProfileFormErrors {
  displayName?: string;
  bio?: string;
  /** One entry for each link, in the same order. */
  links: LinkErrors[];
}

export interface ProfileValues {
  displayName: string;
  bio: string | null;
  links: ProfileLink[];
}

/** `values` holds the cleaned form, or null when something is wrong. */
export function validateProfileForm(form: ProfileForm): {
  errors: ProfileFormErrors;
  values: ProfileValues | null;
} {
  const { nameMin, nameMax, bioMax, linkLabelMax } = PROFILE_LIMITS;
  const displayName = form.displayName.trim();
  const bio = form.bio.trim();
  const errors: ProfileFormErrors = { links: [] };

  if (displayName.length < nameMin || displayName.length > nameMax) {
    errors.displayName = `Display name must be ${nameMin}–${nameMax} characters.`;
  }
  if (bio.length > bioMax) errors.bio = `Bio can be at most ${bioMax} characters.`;

  const seen = new Set<string>();
  const links = form.links.map((link) => {
    const label = link.label.trim();
    const url = normalizeLinkUrl(link.url);
    const linkErrors: LinkErrors = {};
    if (label.length < 1 || label.length > linkLabelMax) {
      linkErrors.label = `Enter a name of 1–${linkLabelMax} characters.`;
    }
    if (url === null) linkErrors.url = 'Enter a valid web address (http or https).';
    else if (seen.has(url)) linkErrors.url = 'This address is already added.';
    else seen.add(url);
    errors.links.push(linkErrors);
    return { label, url: url ?? '' };
  });

  const invalid =
    !!errors.displayName || !!errors.bio || errors.links.some((e) => !!e.label || !!e.url);
  return { errors, values: invalid ? null : { displayName, bio: bio || null, links } };
}
