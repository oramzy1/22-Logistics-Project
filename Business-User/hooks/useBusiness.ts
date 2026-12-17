// Business-User/hooks/useBusiness.ts
// The company the signed-in user schedules for (owner or staff), or null,
// and whether they own a business profile (in either account mode).
import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "expo-router";
import { BusinessContext, BusinessService } from "@/api/business.service";
import { useAuth } from "@/context/AuthContext";

type State = { business: BusinessContext | null; ownsBusiness: boolean };
const EMPTY: State = { business: null, ownsBusiness: false };
let cached: { userId: string; value: State } | null = null;

export function useBusiness() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [state, setState] = useState<State>(cached && cached.userId === userId ? cached.value : EMPTY);
  const [loading, setLoading] = useState(!cached || cached.userId !== userId);

  const refresh = useCallback(async () => {
    if (!userId) {
      cached = null;
      setState(EMPTY);
      setLoading(false);
      return null;
    }
    try {
      const value = await BusinessService.me();
      cached = { userId, value };
      setState(value);
      return value.business;
    } catch {
      return cached?.value.business ?? null;
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    refresh();
  }, [refresh, user?.role]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  return { business: state.business, ownsBusiness: state.ownsBusiness, loading, refresh };
}
