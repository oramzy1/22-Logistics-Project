import { NavLink } from "react-router-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { NAV_ITEMS } from "@/lib/nav";

interface SidebarProps {
  open: boolean;
  onClose: () => void;
}

const LOGO_LIGHT = ("./22logo-light.png");
const LOGO_DARK = ("./22logo-Dark.png");


export function Sidebar({ open, onClose }: SidebarProps) {
  const { can } = useAuth();
  const items = NAV_ITEMS.filter((i) => can(i.permission));
  return (
    <>
      {/* Mobile overlay */}
      {open && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          aria-hidden
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-64 bg-sidebar text-sidebar-foreground transform transition-transform duration-200 ease-in-out lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        )}
      >
        <div className="flex h-16 items-center justify-between px-5 border-b border-sidebar-border">
          <div className="flex items-center gap-2">
            <img
              src={LOGO_LIGHT}
              alt="Logo"
              className="h-10 w-auto lg:hidden"
            />
            <img
              src={LOGO_DARK}
              alt="Logo"
              className="hidden h-10 w-auto lg:block"
            />
          </div>
          <button
            onClick={onClose}
            className="lg:hidden text-sidebar-foreground hover:text-sidebar-accent-foreground"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-5 py-5 text-xs uppercase tracking-wider text-sidebar-foreground/60">
          Admin Panel
        </div>

        <nav className="px-3 space-y-1 overflow-y-auto h-[calc(100vh-7rem)] pb-6">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onClose}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>
    </>
  );
}