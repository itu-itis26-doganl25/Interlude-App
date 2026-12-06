import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { AlbumPage } from './AlbumPage';
import { CataloguePage } from './CataloguePage';
import { SearchPage } from './SearchPage';
import { TrackPage } from './TrackPage';

// Owner: A (Şevval). Catalogue pages (WBS-7.2).
export const catalogueRoutes = [
  <Route key="catalogue" path={paths.catalogue} element={<CataloguePage />} />,
  <Route key="search" path={paths.search} element={<SearchPage />} />,
  <Route key="track" path={paths.track} element={<TrackPage />} />,
  <Route key="album" path={paths.album} element={<AlbumPage />} />,
];
