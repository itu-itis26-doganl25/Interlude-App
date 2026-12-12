// Owner: A (Şevval). "Copy link" for a public playlist: anyone signed in can open
// the link and save the playlist to their library.

import { useEffect, useState } from 'react';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';

type State = 'idle' | 'copied' | 'failed';

export function CopyLinkButton({ playlistId }: { playlistId: number }) {
  const [state, setState] = useState<State>('idle');
  const url = `${window.location.origin}${links.playlist(String(playlistId))}`;

  useEffect(() => {
    if (state !== 'copied') return undefined;
    const timer = window.setTimeout(() => setState('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      // The clipboard API needs a secure context (HTTPS or localhost).
      if (!navigator.clipboard) throw new Error('Clipboard not available');
      await navigator.clipboard.writeText(url);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  return (
    <>
      <button
        type="button"
        className="round-button"
        onClick={copy}
        aria-label={state === 'copied' ? 'Link copied' : 'Copy link'}
        data-tooltip={state === 'copied'
          ? 'Link copied!'
          : 'Copy link'}
      >
        <Icon name="link" />
      </button>
      {state === 'failed' && (
        <span className="playlist-copy-fallback" role="alert">
          Couldn’t copy. Link: <input readOnly value={url} aria-label="Playlist link"
            onFocus={(event) => event.currentTarget.select()} />
        </span>
      )}
    </>
  );
}
