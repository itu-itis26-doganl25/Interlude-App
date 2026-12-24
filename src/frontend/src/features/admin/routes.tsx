import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { AdminReportsPage } from '../moderation/AdminReportsPage';

// FR-11, FR-52 (WBS-3.3): admins review copyright reports. AppRoutes limits these to admins;
// the server checks the role again on every request.
export const adminRoutes = [
  <Route key="admin-reports" path={paths.adminReports} element={<AdminReportsPage />} />,
];
