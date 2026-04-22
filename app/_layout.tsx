// ============================================================
// TruckLog Mobile — Root Layout
// SQLite → Auth → Theme → Shift → Sync + Edge-to-Edge Immersive
// ============================================================

import "../global.css";
import React, { useEffect } from "react";
import { View, ActivityIndicator, Text, Platform } from "react-native";
import { Slot, useRouter, useSegments } from "expo-router";
import { SQLiteProvider } from "expo-sqlite";
import * as SplashScreen from "expo-splash-screen";
import * as NavigationBar from "expo-navigation-bar";
import { StatusBar } from "expo-status-bar";
import { migrateDbIfNeeded } from "@/db/migrations";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ThemeProvider, useTheme } from "@/contexts/ThemeContext";
import { ShiftProvider } from "@/contexts/ShiftContext";
import { SyncProvider } from "@/contexts/SyncContext";

export { ErrorBoundary } from "expo-router";

// ── SRE Telemetry ──
console.log('🔥 [SRE] App Layout Mounting...');
console.log(`🔥 [SRE] Platform: ${Platform.OS} | RN: ${Platform.Version}`);
console.log(`🔥 [SRE] Timestamp: ${new Date().toISOString()}`);

// Prevent splash screen from auto-hiding
SplashScreen.preventAutoHideAsync();

const DB_NAME = "trucklog.db";

// ── Auth Guard: redirects based on auth state ──
function AuthGuard({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    // Let app/index.tsx handle the initial "/" route via <Redirect />
    if (segments.length === 0) return;

    const inAuthGroup = segments[0] === "(auth)";

    if (!isAuthenticated && !inAuthGroup) {
      router.replace("/(auth)/login");
    } else if (isAuthenticated && inAuthGroup) {
      router.replace("/(tabs)/turno");
    }
  }, [isAuthenticated, isLoading, segments]);

  if (isLoading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: "#0F1419",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
        }}
      >
        <ActivityIndicator size="large" color="#3B82F6" />
        <Text
          style={{
            color: "#64748B",
            fontSize: 13,
            letterSpacing: 1,
          }}
        >
          CARGANDO...
        </Text>
      </View>
    );
  }

  return <>{children}</>;
}

// ── Theme-aware wrapper + Android nav bar immersion ──
function ThemedApp() {
  const { isDark } = useTheme();

  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);

  // Android: transparent nav bar for immersive feel
  useEffect(() => {
    if (Platform.OS === "android") {
      NavigationBar.setBackgroundColorAsync("transparent");
      NavigationBar.setButtonStyleAsync(isDark ? "light" : "dark");
      NavigationBar.setPositionAsync("absolute");
    }
  }, [isDark]);

  return (
    <View style={{ flex: 1, backgroundColor: isDark ? "#0F1419" : "#F8FAFC" }}>
      <StatusBar style={isDark ? "light" : "dark"} translucent />
      <AuthGuard>
        <Slot />
      </AuthGuard>
    </View>
  );
}

// ── Root Layout ──
export default function RootLayout() {
  // SRE: Diagnostic beacon — fires once on mount
  useEffect(() => {
    console.log('🔥 [SRE] ══════════════════════════════════════');
    console.log('🔥 [SRE] RootLayout mounted successfully');
    console.log(`🔥 [SRE] DB target: ${DB_NAME}`);
    console.log(`🔥 [SRE] Providers: SQLite → Auth → Theme → Sync → Shift`);
    console.log('🔥 [SRE] ══════════════════════════════════════');
  }, []);

  return (
    <SQLiteProvider databaseName={DB_NAME} onInit={migrateDbIfNeeded}>
      <AuthProvider>
        <ThemeProvider>
          <SyncProvider>
            <ShiftProvider>
              <ThemedApp />
            </ShiftProvider>
          </SyncProvider>
        </ThemeProvider>
      </AuthProvider>
    </SQLiteProvider>
  );
}
