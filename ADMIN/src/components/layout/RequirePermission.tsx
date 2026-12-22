import { Navigate, Outlet } from "react-router-dom";
import { ShieldOff } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { NAV_ITEMS } from "@/lib/nav";
import type { Permission } from "@/types/api";

/** Shows the page only to admins whose role includes `permission`. */
export function RequirePermission({ permission }: { permission: Permission }) {
  const { can, user } = useAuth();
  if (can(permission)) return <Outlet />;

  // The home page isn't for everyone: send them to the first page they can open.
  const first = NAV_ITEMS.find((i) => user?.permissions?.includes(i.permission));
  if (permission === "dashboard" && first) return <Navigate to={first.to} replace />;

  return (
    <div className="flex flex-col items-center justify-center text-center py-24 px-6">
      <ShieldOff className="h-10 w-10 text-muted-foreground mb-4" />
      <h1 className="text-lg font-semibold">You don't have access to this page</h1>
      <p className="text-sm text-muted-foreground mt-2 max-w-sm">
        Your admin role doesn't include it. If you need it, ask an admin who manages the team (Admin Team page).
      </p>
    </div>
  );
}
