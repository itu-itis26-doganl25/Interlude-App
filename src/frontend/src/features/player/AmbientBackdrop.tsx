// The page's glow follows the music: the cover of the song that is playing, blurred into
// soft orbs behind the glass. It rises when a song plays and fades out on pause or stop;
// then (or with no cover) the default orbs from global.css show instead.
//
// The cover is drawn as a blurred <img>, never read through a canvas: media can live on
// another origin (Azure in production) without CORS headers, and reading its pixels would fail.

import { useEffect, useState } from 'react';
import { usePlayer } from './PlayerContext';
import './ambient.css';

interface Layer {
  key: number;
  src: string;
}

export function AmbientBackdrop() {
  const { track, status } = usePlayer();
  const cover = track?.cover || null;
  const playing = status === 'playing' || status === 'loading';
  // The last two covers: the new one fades in over the old one, then the old one goes.
  const [layers, setLayers] = useState<Layer[]>([]);

  useEffect(() => {
    if (!cover) return;
    setLayers((current) => {
      if (current.at(-1)?.src === cover) return current;
      const key = (current.at(-1)?.key ?? 0) + 1;
      return [...current.slice(-1), { key, src: cover }];
    });
  }, [cover]);

  // Lets page decorations (the home equalizer) follow playback too.
  useEffect(() => {
    const root = document.documentElement;
    if (playing) root.dataset.playing = '';
    else delete root.dataset.playing;
    return () => { delete root.dataset.playing; };
  }, [playing]);

  return (
    <div className="ambient" data-on={cover && playing ? '' : undefined} aria-hidden="true">
      {layers.map((layer) => (
        <div key={layer.key} className="ambient-layer">
          <img className="ambient-orb ambient-orb-a" src={layer.src} alt="" />
          <img className="ambient-orb ambient-orb-b" src={layer.src} alt="" />
          <img className="ambient-orb ambient-orb-c" src={layer.src} alt="" />
        </div>
      ))}
    </div>
  );
}
