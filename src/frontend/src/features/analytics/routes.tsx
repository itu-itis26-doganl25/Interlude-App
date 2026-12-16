import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { DashboardPage } from './DashboardPage';
import { ListenerStatsPage } from './ListenerStatsPage';

// Owner: E (Efe). Musician dashboard (WBS-13.1). Mounted for musicians only (AppRoutes);
// the analytics API enforces the same rule on the server.
export const analyticsRoutes = [
  <Route key="dashboard" path={paths.dashboard} element={<DashboardPage />} />,
];

// "Your stats" (WBS-12.2). Mounted for every signed-in user.
export const listenerStatsRoutes = [
  <Route key="listener-stats" path={paths.stats} element={<ListenerStatsPage />} />,
];
