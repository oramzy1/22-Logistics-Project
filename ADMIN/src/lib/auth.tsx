import {
  createContext,
  useContext,
  useState,
  useEffect,
  ReactNode,
} from "react";
import { api, getToken, setToken, clearToken } from "./api";
import { getDeviceToken, saveDeviceToken, SignedIn } from "./security";

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string | null;
  avatarUrl?: string | null;
}
interface AuthCtx {
  user: AdminUser | null;
  /** Throws an ApiError with data.code TWO_FACTOR_REQUIRED when a code is needed. */
  login: (email: string, password: string) => Promise<void>;
  completeSignIn: (session: SignedIn) => void;
  updateUser: (changes: Partial<AdminUser>) => void;
  logout: () => void;
  isLoading: boolean;
}

const Ctx = createContext<AuthCtx>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // useEffect(() => {
  //   // Restore session from token - decode payload (no extra request needed)
  //   const token = getToken();
  //   if (token) {
  //     try {
  //       const payload = JSON.parse(atob(token.split('.')[1]));
  //       if (payload.exp * 1000 > Date.now()) {
  //         setUser({ id: payload.id, name: payload.name ?? 'Admin', email: payload.email ?? '', role: payload.role });
  //       } else {
  //         clearToken();
  //       }
  //     } catch {
  //       clearToken();
  //     }
  //   }
  //   setIsLoading(false);
  // }, []);

  useEffect(() => {
    const token = getToken();
    if (token) {
      try {
        const payload = JSON.parse(atob(token.split(".")[1]));

        // Check both JWT expiry AND admin-configured session timeout
        const timeoutMinutes = parseInt(
          localStorage.getItem("admin_session_timeout_minutes") ?? "480", // default 8h matches JWT
        );
        const sessionExpiry = payload.iat * 1000 + timeoutMinutes * 60 * 1000;
        const isExpired =
          payload.exp * 1000 < Date.now() || sessionExpiry < Date.now();

        if (!isExpired) {
          setUser({
            id: payload.id,
            name: payload.name ?? payload.email ?? "Admin",
            email: payload.email ?? "",
            role: payload.role,
          });
          // The token holds only the id and role
          api.get<AdminUser>("/users/me").then(setUser).catch(() => {});
        } else {
          clearToken();
        }
      } catch {
        clearToken();
      }
    }
    setIsLoading(false);
  }, []);

  const completeSignIn = (session: SignedIn) => {
    saveDeviceToken(session.trustToken);
    setToken(session.token);
    setUser(session.user);
  };

  const login = async (email: string, password: string) =>
    completeSignIn(await api.post<SignedIn>("/admin/auth/login", { email, password, trustToken: getDeviceToken() }));

  const updateUser = (changes: Partial<AdminUser>) => setUser((u) => (u ? { ...u, ...changes } : u));

  const logout = () => {
    clearToken();
    setUser(null);
    window.location.href = "/login";
  };

  return (
    <Ctx.Provider value={{ user, login, completeSignIn, updateUser, logout, isLoading }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);

export const initialsOf = (name?: string) =>
  name?.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase() || "AD";
