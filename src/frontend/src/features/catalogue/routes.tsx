import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { FeaturePlaceholder } from '../../components/FeaturePlaceholder';
import { CataloguePage } from './CataloguePage';
import { SearchPage } from './SearchPage';
import { TrackPage } from './TrackPage';

// Ownership: catalogue/streaming developer. Replace temporary page elements here.
export const catalogueRoutes = [
  <Route key="catalogue" path={paths.catalogue} element={<CataloguePage />} />,
  <Route key="search" path={paths.search} element={<SearchPage />} />,
  <Route key="track" path={paths.track} element={<TrackPage />} />,
  <Route key="album" path={paths.album} element={
    <FeaturePlaceholder label="DISCOVER" title="Album details" icon="disc"
      description="Explore an album and its tracks."
      detail="The catalogue team will display album metadata and its tracks." />
  } />,
];
