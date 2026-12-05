import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { getCurrentRole, homePathForRole, isAuthenticated, signOut, type UserRole } from '../../services/auth';
export default function ProtectedRoute({ role }: { role: UserRole | UserRole[] }) {
  const location = useLocation();
  if (!isAuthenticated()) { signOut(); return <Navigate to="/login" replace state={{ from: location.pathname }} />; }
  const current = getCurrentRole();
  const allowed = Array.isArray(role) ? role : [role];
  if (!current || !allowed.includes(current)) return <Navigate to={homePathForRole(current)} replace />;
  return <Outlet />;
}
