import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { firstAllowed, isStaff } from '../utils/nav';

export const homeFor = (u) => (isStaff(u) ? '/admin' : '/employee');
/** area='staff' (admin, supervisor, viewer) or 'employee' (drivers). */
export function RequireArea({ area }) {
  const { user, booting } = useAuth();
  const loc = useLocation();
  if (booting) return <div className="p-10 text-muted">Loading…</div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if ((area === 'staff') !== isStaff(user)) return <Navigate to={homeFor(user)} replace />;
  return <Outlet />;
}
/** Page-level permission gate. Direct URL visits without the permission see a clear message. */
export function RequirePerm({ perm }) {
  const { can } = useAuth();
  if (can(perm)) return <Outlet />;
  return (
    <div className="card p-8 max-w-lg" role="alert"><h1 className="text-xl font-bold mb-2">You don’t have access to this page</h1>
      <p className="text-sm text-muted mb-4">Your account is missing the “{perm}” permission. Ask an administrator if you need it.</p></div>
  );
}
/** /admin landing: dashboard when allowed, otherwise the first page this user may open. */
export function StaffHome({ children }) {
  const { user, can } = useAuth();
  return can('dashboard.view') ? children : <Navigate to={firstAllowed(user)} replace />;
}
export function PublicOnly() {
  const { user, booting } = useAuth();
  if (booting) return null;
  return user ? <Navigate to={homeFor(user)} replace /> : <Outlet />;
}
export const HomeRedirect = () => { const { user } = useAuth(); return <Navigate to={user ? homeFor(user) : '/login'} replace />; };
