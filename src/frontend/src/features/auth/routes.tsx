import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { LoginPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';
import './auth.css';

// Ownership: authentication & profile developer. Replace temporary elements here.
export const authRoutes = [
  <Route key="login" path={paths.login} element={<LoginPage />} />,
  <Route key="register" path={paths.register} element={<RegisterPage />} />,
];
