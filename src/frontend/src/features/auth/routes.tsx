import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { FeaturePlaceholder } from '../../components/FeaturePlaceholder';
import { LoginPage } from './LoginPage';
import './auth.css';

// Ownership: authentication & profile developer. Replace temporary elements here.
export const authRoutes = [
  <Route key="login" path={paths.login} element={<LoginPage />} />,
  <Route key="register" path={paths.register} element={
    <FeaturePlaceholder label="ACCOUNT" title="Create an account" icon="user"
      description="Join Interlude as a listener or an independent musician."
      detail="The authentication owner will add registration, validation, and account role selection." />
  } />,
];
