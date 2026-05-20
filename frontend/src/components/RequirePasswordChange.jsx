import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/store/auth';

export default function RequirePasswordChange({ children }) {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  const onProfile = location.pathname === '/profile' || location.pathname.startsWith('/settings/profile');
  if (user?.must_change_password && !onProfile) {
    return <Navigate to="/profile?firstRun=1" replace />;
  }
  return children;
}
