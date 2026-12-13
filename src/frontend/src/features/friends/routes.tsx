import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { FriendsListeningPage } from './FriendsListeningPage';
import './friends.css';

// Owner: D (Kağan Temur).
export const friendRoutes = [
  <Route key="friends" path={paths.friends} element={<FriendsListeningPage />} />,
];
