import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { PlaylistListPage } from './PlaylistListPage';
import { PlaylistDetailPage } from './PlaylistDetailPage';

// WBS-8.4: Playlist management UI (FR-47, FR-48).
export const playlistRoutes = [
  <Route
    key="playlists"
    path={paths.playlists}
    element={<PlaylistListPage />}
  />,
  <Route
    key="playlist"
    path={paths.playlist}
    element={<PlaylistDetailPage />}
  />,
];
