import { Route } from 'react-router-dom';
import { paths } from '../../app/paths';
import { RoomListPage } from './RoomListPage';
import { RoomDetailPage } from './RoomDetailPage';
import './rooms.css';

// Room UI integration: B (Lara Doğan).
// Room module lead: D (Kağan Temur).

export const roomRoutes = [
  <Route
    key="rooms"
    path={paths.rooms}
    element={<RoomListPage />}
  />,
  <Route
    key="room"
    path={paths.room}
    element={<RoomDetailPage />}
  />,
];
