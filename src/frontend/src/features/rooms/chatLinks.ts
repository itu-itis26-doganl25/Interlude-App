// Finding http(s) links in chat text.

export const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/gi;

export function parse(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

export function findLinks(text: string): URL[] {
  return [...text.matchAll(URL_PATTERN)]
    .map((match) => parse(match[0]))
    .filter((url): url is URL => url !== null);
}

