import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { Loader2 } from 'lucide-react';

export function ProtectedRoute() {
  const { user, isLoading } = useAuth();
  // Wait for the role too, so pages don't flash "no access".
  if (isLoading || (user && !user.permissions)) return (
    <div className="min-h-screen flex items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
  return user ? <Outlet /> : <Navigate to="/login" replace />;
}