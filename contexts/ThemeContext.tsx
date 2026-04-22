// ============================================================
// TruckLog Mobile — Theme Context
// Manages dark/light theme with SQLite persistence
// ============================================================

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";
import {
  useColorScheme as useSystemColorScheme,
  Appearance,
} from "react-native";
import { useSQLiteContext } from "expo-sqlite";
import {
  getSettings,
  updateTheme as updateThemeDb,
} from "@/db/repositories/settingsRepository";
import { useAuth } from "./AuthContext";

type ThemeMode = "light" | "dark" | "system";
type ResolvedTheme = "light" | "dark";

interface ThemeContextType {
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
  isDark: boolean;
  setTheme: (theme: ThemeMode) => Promise<void>;
  toggleTheme: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: "dark",
  resolvedTheme: "dark",
  isDark: true,
  setTheme: async () => { },
  toggleTheme: async () => { },
});

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const systemColorScheme = useSystemColorScheme();
  const [theme, setThemeState] = useState<ThemeMode>("dark");

  // Load theme from settings when user is available
  useEffect(() => {
    if (user) {
      loadTheme();
    }
  }, [user]);

  const loadTheme = async () => {
    if (!user) return;
    try {
      const settings = await getSettings(db, user.ownerId);
      setThemeState(settings.theme);
    } catch (error) {
      console.error("Error loading theme:", error);
    }
  };

  const resolvedTheme: ResolvedTheme =
    theme === "system"
      ? systemColorScheme === "dark"
        ? "dark"
        : "light"
      : theme;

  const isDark = resolvedTheme === "dark";

  const setTheme = useCallback(
    async (newTheme: ThemeMode) => {
      setThemeState(newTheme);
      if (user) {
        try {
          await updateThemeDb(db, user.ownerId, newTheme);
        } catch (error) {
          console.error("Error saving theme:", error);
        }
      }
    },
    [db, user]
  );

  const toggleTheme = useCallback(async () => {
    const newTheme = isDark ? "light" : "dark";
    await setTheme(newTheme);
  }, [isDark, setTheme]);

  return (
    <ThemeContext.Provider
      value={{ theme, resolvedTheme, isDark, setTheme, toggleTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
}
