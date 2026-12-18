// Chat text with clickable links, and a preview under a message for the first link
// in it: the picture itself for an image address, the video's thumbnail for
// YouTube, otherwise a small card with the site's name. Only http(s) links count.

import type { ReactNode } from 'react';

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/gi;
const IMAGE_PATH = /\.(png|jpe?g|gif|webp|avif)$/i;

function parse(url: string): URL | null {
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

/** The text with every link turned into an anchor that opens in a new tab. */
export function LinkifiedText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    const url = parse(match[0]);
    if (!url) continue;
    if (start > last) parts.push(text.slice(last, start));
    parts.push(
      <a key={start} className="room-chat-url" href={url.href} target="_blank" rel="noopener noreferrer nofollow">
        {match[0]}
      </a>,
    );
    last = start + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

function readablePath(url: URL): string {
  const raw = url.pathname + url.search;
  let path = raw;
  try { path = decodeURI(raw); } catch { /* keep it encoded */ }
  return path.length > 1 ? path.slice(0, 80) : site(url);
}

const site = (url: URL) => url.hostname.replace(/^www\./, '');

function youtubeId(url: URL): string | null {
  const host = url.hostname.replace(/^www\.|^m\./, '');
  const id = host === 'youtu.be'
    ? url.pathname.slice(1)
    : host === 'youtube.com' || host === 'music.youtube.com'
      ? (url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed)\/([^/]+)/)?.[1] ?? '')
      : '';
  return /^[\w-]{6,20}$/.test(id) ? id : null;
}

/** A preview of the first link in the text, or nothing. */
export function LinkEmbed({ text }: { text: string }) {
  const url = findLinks(text)[0];
  if (!url) return null;
  const host = site(url);
  const video = youtubeId(url);

  if (IMAGE_PATH.test(url.pathname)) {
    return (
      <a className="room-chat-embed room-chat-embed-image" href={url.href} target="_blank" rel="noopener noreferrer nofollow">
        <img src={url.href} alt={`Picture from ${host}`} loading="lazy" referrerPolicy="no-referrer" />
      </a>
    );
  }

  return (
    <a className="room-chat-embed" href={url.href} target="_blank" rel="noopener noreferrer nofollow">
      {video && (
        <img
          className="room-chat-embed-thumb"
          src={`https://i.ytimg.com/vi/${video}/hqdefault.jpg`}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      )}
      <span className="room-chat-embed-text">
        <span className="room-chat-embed-site">{video ? 'YouTube' : host}</span>
        <span className="room-chat-embed-path">{video ? 'Watch the video' : readablePath(url)}</span>
      </span>
    </a>
  );
}
