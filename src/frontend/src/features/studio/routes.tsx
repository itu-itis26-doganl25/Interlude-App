import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { SongFormPage } from './SongFormPage';
import { StudioPage } from './StudioPage';

// Owner: A (Şevval). Studio pages (WBS-6.1). Mounted for musicians only (AppRoutes);
// the catalogue API enforces the same rules on the server.
export const studioRoutes = [
  <Route key="studio" path={paths.studio} element={<StudioPage />} />,
  <Route key="studio-upload" path={paths.studioUpload} element={<SongFormPage />} />,
  <Route key="studio-edit-song" path={paths.studioEditSong} element={<SongFormPage editing />} />,
];
