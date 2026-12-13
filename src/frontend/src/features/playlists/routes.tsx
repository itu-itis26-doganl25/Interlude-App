import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { PlaylistListPage } from './PlaylistListPage';
import { PlaylistDetailPage } from './PlaylistDetailPage';
import { LikedSongsPage } from '../library/LikedSongsPage';

// WBS-8.4: Playlist management UI (FR-47, FR-48).
export const playlistRoutes = [
  <Route
    key="playlists"
    path={paths.playlists}
    element={<PlaylistListPage />}
  />,
  // Before /playlists/:playlistId in reading order; React Router ranks the
  // fixed path higher anyway, so "liked" is never taken for a playlist id.
  <Route
    key="liked-songs"
    path={paths.likedSongs}
    element={<LikedSongsPage />}
  />,
  <Route
    key="playlist"
    path={paths.playlist}
    element={<PlaylistDetailPage />}
  />,
];
