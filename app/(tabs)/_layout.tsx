// ============================================================
// TruckLog Mobile — Tabs Layout
// Industrial tab navigation — edge-to-edge safe
// ============================================================

import React from "react";
import { Platform } from "react-native";
import { Tabs } from "expo-router";
import FontAwesome from "@expo/vector-icons/FontAwesome";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";

function TabBarIcon(props: {
  name: React.ComponentProps<typeof FontAwesome>["name"];
  color: string;
}) {
  return <FontAwesome size={21} style={{ marginBottom: -2 }} {...props} />;
}

export default function TabLayout() {
  const { isDark } = useTheme();
  const insets = useSafeAreaInsets();

  // On Android with transparent nav bar, we need bottom padding
  // so the tab bar doesn't sit behind the gesture pill
  const bottomPadding = Platform.OS === "android" ? Math.max(insets.bottom, 4) : 8;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#3B82F6",
        tabBarInactiveTintColor: isDark ? "#4A5568" : "#94A3B8",
        tabBarStyle: {
          backgroundColor: isDark ? "#0F1419" : "#FFFFFF",
          borderTopColor: isDark ? "#1A1F2E" : "#E2E8F0",
          borderTopWidth: 1,
          height: 56 + bottomPadding,
          paddingBottom: bottomPadding,
          paddingTop: 6,
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "600",
          letterSpacing: 0.3,
        },
      }}
    >
      <Tabs.Screen
        name="turno"
        options={{
          title: "Turno",
          tabBarIcon: ({ color }) => (
            <TabBarIcon name="clipboard" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="historial"
        options={{
          title: "Historial",
          tabBarIcon: ({ color }) => (
            <TabBarIcon name="list-alt" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="config"
        options={{
          title: "Config",
          tabBarIcon: ({ color }) => <TabBarIcon name="cog" color={color} />,
        }}
      />
    </Tabs>
  );
}
