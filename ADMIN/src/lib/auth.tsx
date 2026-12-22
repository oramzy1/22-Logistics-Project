import {
  createContext,
  useCallback,
  useContext,
  useState,
  useEffect,
  ReactNode,
} from "react";
import { api, getToken, setToken, clearToken } from "./api";
import { getDeviceToken, saveDeviceToken, SignedIn } from "./security";
import type { AdminMe, AdminRole, Permission } from "@/types/api";

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string | null;
  avatarUrl?: string | null;
  /** Filled in by GET /admin/me after sign-in. */
  adminRole?: AdminRole;
  permissions?: Permission[];
  require2fa?: boolean;
  twoFactorOn?: boolean;
}
interface AuthCtx {
  user: AdminUser | null;
  /** Throws an ApiError with data.code TWO_FACTOR_REQUIRED or TWO_FACTOR_SETUP_REQUIRED when more is needed. */
  login: (email: string, password: string) => Promise<void>;
  completeSignIn: (session: SignedIn) => void;
  updateUser: (changes: Partial<AdminUser>) => void;
  /** Reloads role and permissions, e.g. after two-step settings change. */
  refreshAccess: () => Promise<void>;
  can: (permission: Permission) => boolean;
  logout: () => void;
  isLoading: boolean;
}

const Ctx = createContext<AuthCtx>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshAccess = useCallback(async () => {
    const me = await api.get<AdminMe>("/admin/me");
    setUser((u) => ({ ...(u ?? {}), ...me }));
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setIsLoading(false);
      return;
    }
    try {
      const payload = JSON.parse(atob(token.split(".")[1]));
      // Check both JWT expiry AND admin-configured session timeout
      const timeoutMinutes = parseInt(
        localStorage.getItem("admin_session_timeout_minutes") ?? "480", // default 8h matches JWT
      );
      const sessionExpiry = payload.iat * 1000 + timeoutMinutes * 60 * 1000;
      if (payload.exp * 1000 < Date.now() || sessionExpiry < Date.now()) {
        clearToken();
        setIsLoading(false);
        return;
      }
      setUser({ id: payload.id, name: "Admin", email: "", role: payload.role });
      // The token holds only the id and role; permissions come from the server.
      refreshAccess()
        .catch(() => {
          clearToken();
          setUser(null);
        })
        .finally(() => setIsLoading(false));
    } catch {
      clearToken();
      setIsLoading(false);
    }
  }, [refreshAccess]);

  const completeSignIn = (session: SignedIn) => {
    saveDeviceToken(session.trustToken);
    setToken(session.token);
    setUser(session.user);
    refreshAccess().catch(() => {});
  };

  const login = async (email: string, password: string) =>
    completeSignIn(await api.post<SignedIn>("/admin/auth/login", { email, password, trustToken: getDeviceToken() }));

  const updateUser = (changes: Partial<AdminUser>) => setUser((u) => (u ? { ...u, ...changes } : u));

  const can = (permission: Permission) => !!user?.permissions?.includes(permission);

  const logout = () => {
    clearToken();
    setUser(null);
    window.location.href = "/login";
  };

  return (
    <Ctx.Provider value={{ user, login, completeSignIn, updateUser, refreshAccess, can, logout, isLoading }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);

export const initialsOf = (name?: string) =>
  name?.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase() || "AD";
