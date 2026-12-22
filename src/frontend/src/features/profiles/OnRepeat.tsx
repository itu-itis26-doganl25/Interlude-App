// "On repeat" on your own profile: your 30 most played songs of the last 30 days.
// Moved here from the home page. Extra, so it stays quiet when it can't load.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '../../app/paths';
import { analyticsApi } from '../analytics/api';
import type { DiscoverySong } from '../discovery/api';
import { SongList } from '../discovery/DiscoverySections';

/** How many songs "On repeat" lists. */
export const ON_REPEAT_COUNT = 30;

export function OnRepeat() {
  const [songs, setSongs] = useState<DiscoverySong[] | null>(null);

  useEffect(() => {
    let active = true;
    analyticsApi.listenerStats('30d', ON_REPEAT_COUNT)
      .then((stats) => {
        if (!active) return;
        setSongs(stats.top_songs.map(({ song }) => ({
          id: song.id, title: song.title, artist: song.artist, cover: song.cover,
          album: null, album_title: null, genre: '', duration_seconds: null,
        })));
      })
      .catch(() => { if (active) setSongs([]); });
    return () => { active = false; };
  }, []);

  if (!songs || songs.length === 0) return null;
  return (
    <section className="profile-section" aria-labelledby="on-repeat-title">
      <div className="profile-section-head">
        <h2 id="on-repeat-title">On repeat</h2>
        <Link className="text-link" to={paths.stats}>Your stats</Link>
      </div>
      <p className="profile-section-note">Your most played songs of the last 30 days.</p>
      <SongList songs={songs} labelId="on-repeat-title" ranked />
    </section>
  );
}
