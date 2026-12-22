import { ProfilePage } from './ProfilePage';
import { AllAboutPage } from './AllAboutArtist';
import { EditProfilePage } from './EditProfilePage';
import { FollowListPage } from './FollowListPage';
import { FriendsPage } from './FriendsPage';
import './profiles.css';
import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { ReportPage } from '../moderation/ReportPage';
import { SettingsPage } from '../settings/SettingsPage';

// Ownership: auth and profiles developer. Layout and authorization guards are shared.
export const profileRoutes = [
  <Route key="profile" path={paths.profile} element={<ProfilePage />} />,
  <Route key="edit-profile" path={paths.editProfile} element={<EditProfilePage />} />,
  <Route key="settings" path={paths.settings} element={<SettingsPage />} />,
  <Route key="followers" path={paths.followers} element={<FollowListPage kind="followers" />} />,
  <Route key="following" path={paths.following} element={<FollowListPage kind="following" />} />,
  <Route key="user-followers" path={paths.userFollowers} element={<FollowListPage kind="followers" />} />,
  <Route key="user-following" path={paths.userFollowing} element={<FollowListPage kind="following" />} />,
  <Route key="friends" path={paths.friends} element={<FriendsPage />} />,
  <Route key="user" path={paths.user} element={<ProfilePage />} />,
  <Route key="musician" path={paths.musician} element={<ProfilePage />} />,
  <Route key="musician-songs" path={paths.musicianSongs} element={<AllAboutPage />} />,
  <Route key="report-musician" path={paths.reportMusician} element={<ReportPage />} />,
];
