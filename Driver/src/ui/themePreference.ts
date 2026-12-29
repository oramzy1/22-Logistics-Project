// App theme: Dark (the default), Light, or follow the phone (System).
// Stored on the device and applied through Appearance, so every
// useColorScheme()/useAppTheme() in the app follows it.
import { useEffect, useState } from "react";
import { Appearance } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type ThemePref = "dark" | "light" | "system";
export const DEFAULT_THEME: ThemePref = "dark";
const KEY = "theme_pref_v1";

let current: ThemePref = DEFAULT_THEME;
const listeners = new Set<(p: ThemePref) => void>();

function apply(pref: ThemePref) {
  // null hands control back to the phone's own setting (RN sends "unspecified").
  Appearance.setColorScheme(pref === "system" ? null : pref);
}

// Dark straight away, before the stored choice is read, so the first frame isn't light.
apply(DEFAULT_THEME);

/** Reads the saved choice and applies it. Call once while the splash shows. */
export async function initThemePreference(): Promise<ThemePref> {
  try {
    const saved = (await AsyncStorage.getItem(KEY)) as ThemePref | null;
    if (saved === "dark" || saved === "light" || saved === "system") current = saved;
  } catch {}
  apply(current);
  return current;
}

export async function setThemePreference(pref: ThemePref) {
  current = pref;
  apply(pref);
  listeners.forEach((l) => l(pref));
  try {
    await AsyncStorage.setItem(KEY, pref);
  } catch {}
}

export function useThemePreference(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState(current);
  useEffect(() => {
    listeners.add(setPref);
    setPref(current);
    return () => void listeners.delete(setPref);
  }, []);
  return [pref, setThemePreference];
}
