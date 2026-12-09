// Оболочка каждой страницы для залогиненного пользователя: верхняя навигация,
// текущий пользователь, выход и <Outlet/>, где React Router рендерит найденную
// страницу. Заодно это guard маршрутов: без сессии поддержки перенаправляет на
// /login.
import { NavLink, Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';

export function Layout() {
  const { user, loading, logout } = useAuth();
  if (loading) return <p className="page">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;

  return (
    <>
      <header className="header">
        <strong>MiniCloud Support</strong>
        <nav className="header__nav">
          <NavLink to="/servers">Servers</NavLink>
          <NavLink to="/users">Users</NavLink>
          <NavLink to="/report">Report</NavLink>
        </nav>
        <span className="header__user">{user.email}</span>
        <button className="button" onClick={logout}>
          Log out
        </button>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  );
}
