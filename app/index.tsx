// ============================================================
// TruckLog Mobile — Root Index (Traffic Controller)
// Synchronous redirect based on auth state.
// Eliminates the race condition of useEffect + router.replace.
// ============================================================

import { Redirect } from "expo-router";
import { View, ActivityIndicator, Text } from "react-native";
import { useAuth } from "@/contexts/AuthContext";

export default function Index() {
  const { isAuthenticated, isLoading } = useAuth();

  // While session is being restored, show loading indicator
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

  // Synchronous redirect — runs in the same render cycle
  if (isAuthenticated) {
    return <Redirect href="/(tabs)/turno" />;
  }

  return <Redirect href="/(auth)/login" />;
}
