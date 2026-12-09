// Таблица маршрутов консоли поддержки. Всё, кроме /login, находится внутри
// <Layout>, который перенаправляет на /login при отсутствии сессии поддержки.
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { ReportPage } from './pages/ReportPage';
import { ServerPage } from './pages/ServerPage';
import { ServersPage } from './pages/ServersPage';
import { UsersPage } from './pages/UsersPage';

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Layout />}>
        <Route index element={<Navigate to="/servers" replace />} />
        <Route path="/servers" element={<ServersPage />} />
        <Route path="/servers/:id" element={<ServerPage />} />
        <Route path="/users" element={<UsersPage />} />
        <Route path="/report" element={<ReportPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
