import { useAuth } from "@/context/AuthContext";
import { BrandSplash } from "@/src/ui/BrandSplash";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";

// How long the logo stays up at least.
const MIN_LOGO_MS = 1500;

export default function StartScreen() {
  const router = useRouter();
  const { isLoading, isAuthenticated } = useAuth();
  const [minDelayDone, setMinDelayDone] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setMinDelayDone(true), MIN_LOGO_MS);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (isLoading || !minDelayDone) return;

    const navigate = async () => {
      if (isAuthenticated) return router.replace("/(tabs)");
      // Set once onboarding is finished or skipped. Cleared when the app is
      // uninstalled, because android.allowBackup is off in app.json.
      const hasLaunched = await AsyncStorage.getItem("hasLaunched").catch(() => null);
      router.replace(hasLaunched ? "/(auth)/sign-in" : "/(auth)/onboarding");
    };

    navigate();
  }, [isLoading, isAuthenticated, minDelayDone, router]);

  return <BrandSplash />;
}
