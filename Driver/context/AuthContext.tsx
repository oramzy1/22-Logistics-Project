// Driver/context/AuthContext
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  JSX,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { socketService } from "@/api/socket.service";
import { markSignedOut } from "@/src/utils/deviceAuth";
import { GoogleSignin } from "@react-native-google-signin/google-signin";

type Role = "INDIVIDUAL" | "BUSINESS" | "DRIVER" | "ADMIN" | null;

interface AuthUser {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: Role;
  authProvider: "email" | "google" | "apple" | "hybrid";
  avatarUrl?: string;
  businessProfile?: { logoUrl?: string } | null;
  /** "Stay signed in" choice in days; 0 = sign in every time the app opens. */
  sessionDays?: number;
  driverProfile?: any;
}

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  role: Role;
  isBusiness: boolean;
  isIndividual: boolean;
  setAuthData: (token: string, user: AuthUser) => Promise<void>;
  clearAuthData: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateUser: (updates: Partial<AuthUser>) => Promise<void>;
  /** Saves a new "stay signed in" choice and the token issued for it. */
  setSessionLength: (days: number, newToken: string) => Promise<void>;
  continueAsGuest: () => void;
  isGuest: boolean;
  signOut: () => Promise<void>;
}

const SESSION_DAYS_KEY = "session_days";

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export function AuthProvider({
  children,
}: {
  children: React.ReactNode;
}): JSX.Element {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  console.log("🔐 Auth state:", { user, isAuthenticated, isLoading, isGuest });

  const continueAsGuest = () => {
    setIsGuest(true);
    setIsAuthenticated(false);
    setUser(null);
  };

  useEffect(() => {
    const loadFromStorage = async () => {
      try {
        // "Sign in every time": the last session ends when the app closes.
        if ((await AsyncStorage.getItem(SESSION_DAYS_KEY)) === "0") {
          await AsyncStorage.multiRemove(["token", "user"]);
          return;
        }
        const storedToken = await AsyncStorage.getItem("token");
        const storedUser = await AsyncStorage.getItem("user");
        if (storedToken && storedUser) {
          const parsedUser: AuthUser = JSON.parse(storedUser);
          setToken(storedToken);
          setUser(parsedUser);
          setIsAuthenticated(true);
          //  if (parsedUser.role === 'DRIVER' && parsedUser.driverProfile?.id) {
          //    socketService.connect(parsedUser.id, parsedUser.driverProfile.id);
          // }

          if (parsedUser.role === "DRIVER" && parsedUser.driverProfile?.id) {
            socketService.connect(parsedUser.id, parsedUser.driverProfile.id);
          } else if (parsedUser.role === "DRIVER") {
            // driverProfile.id missing from old stored session - refresh from API
            // (this only runs once; after refresh the new user is stored with id)
            try {
              const { UserService } = await import("../api/user.service");
              const freshUser = await UserService.getMe();
              await AsyncStorage.setItem("user", JSON.stringify(freshUser));
              setUser(freshUser);
              if (freshUser.driverProfile?.id) {
                socketService.connect(freshUser.id, freshUser.driverProfile.id);
              }
            } catch (_) {
              // If refresh fails, fall through - driver just won't receive requests until next login
            }
          }
          console.log(
            "🔐 Stored driverProfile:",
            parsedUser.driverProfile?.id ?? "MISSING",
          );
        }
      } catch (error) {
        console.error("Failed to load auth from storage:", error);
      } finally {
        setIsLoading(false);
      }
    };
    loadFromStorage();
  }, []);
  const setAuthData = useCallback(
    async (newToken: string, newUser: AuthUser) => {
      setIsLoading(true);
      await AsyncStorage.setItem("token", newToken);
      await AsyncStorage.setItem("user", JSON.stringify(newUser));
      if (typeof newUser.sessionDays === "number")
        await AsyncStorage.setItem(SESSION_DAYS_KEY, String(newUser.sessionDays));
      setToken(newToken);
      setIsAuthenticated(true);
      setUser(newUser);
      if (newUser.role === "DRIVER" && newUser.driverProfile?.id) {
        socketService.connect(newUser.id, newUser.driverProfile.id);
      }
      setIsLoading(false);
    },
    [],
  );

  const clearAuthData = useCallback(async () => {
    await AsyncStorage.removeItem("token");
    await AsyncStorage.removeItem("user");
    await AsyncStorage.removeItem(SESSION_DAYS_KEY);
    try {
      const hasUser = GoogleSignin.hasPreviousSignIn();

      if (hasUser) {
        await GoogleSignin.signOut();
      }
    } catch (_) {}
    socketService.disconnect();
    setToken(null);
    setUser(null);
    setIsAuthenticated(false);
    setIsGuest(false);
  }, []);

  const signOut = useCallback(async () => {
    markSignedOut();
    await clearAuthData();
  }, [clearAuthData]);

  // Fetch fresh data from API and sync to storage + state
  const refreshUser = useCallback(async () => {
    setIsLoading(true);
    try {
      const { UserService } = await import("../api/user.service");
      const freshUser = await UserService.getMe();
      await AsyncStorage.setItem("user", JSON.stringify(freshUser));
      setUser(freshUser);
    } catch (error) {
      console.error("Failed to refresh user:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const updateUser = useCallback(async (updates: Partial<AuthUser>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = {
        ...prev,
        ...updates,
        businessProfile: updates.businessProfile
          ? { ...prev.businessProfile, ...updates.businessProfile }
          : prev.businessProfile,
        driverProfile: updates.driverProfile
          ? { ...prev.driverProfile, ...updates.driverProfile }
          : prev.driverProfile,
      };
      AsyncStorage.setItem("user", JSON.stringify(updated));
      return updated;
    });
  }, []);

  useEffect(() => {
    if (user?.role !== "DRIVER") return;

    const unsubscribe = socketService.onLicenseVerified(
      ({ status }: { status: string }) => {
        updateUser({
          driverProfile: {
            ...user?.driverProfile,
            licenseStatus: status,
          },
        });
      },
    );

    return unsubscribe;
  }, [user?.role, user?.driverProfile, updateUser]);

  const setSessionLength = useCallback(async (days: number, newToken: string) => {
    await AsyncStorage.multiSet([["token", newToken], [SESSION_DAYS_KEY, String(days)]]);
    setToken(newToken);
    setUser((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, sessionDays: days };
      AsyncStorage.setItem("user", JSON.stringify(updated));
      return updated;
    });
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isAuthenticated: !!token,
        role: user?.role ?? null,
        isBusiness: user?.role === "BUSINESS",
        isIndividual: user?.role === "INDIVIDUAL",
        setAuthData,
        clearAuthData,
        refreshUser,
        updateUser,
        setSessionLength,
        continueAsGuest,
        isGuest,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
