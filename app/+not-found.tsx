// ============================================================
// TruckLog Mobile — 404 Not Found (Smart Fallback)
// Auto-recovers by redirecting to the correct screen
// based on auth state after a brief delay.
// ============================================================

import { useEffect } from "react";
import { View, Text, TouchableOpacity, ActivityIndicator } from "react-native";
import { Link, Stack, useRouter } from "expo-router";
import FontAwesome from "@expo/vector-icons/FontAwesome";
import { useAuth } from "@/contexts/AuthContext";

export default function NotFoundScreen() {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();

  // Auto-recovery: redirect to the correct screen
  useEffect(() => {
    if (isLoading) return;

    const timeout = setTimeout(() => {
      if (isAuthenticated) {
        router.replace("/(tabs)/turno");
      } else {
        router.replace("/(auth)/login");
      }
    }, 1500);

    return () => clearTimeout(timeout);
  }, [isAuthenticated, isLoading]);

  return (
    <>
      <Stack.Screen options={{ title: "No encontrado" }} />
      <View
        style={{
          flex: 1,
          backgroundColor: "#0F1419",
          alignItems: "center",
          justifyContent: "center",
          padding: 40,
        }}
      >
        <FontAwesome name="exclamation-triangle" size={48} color="#F59E0B" />
        <Text
          style={{
            fontSize: 20,
            fontWeight: "700",
            color: "#F1F5F9",
            marginTop: 16,
            marginBottom: 8,
          }}
        >
          Pantalla no encontrada
        </Text>
        <Text
          style={{
            fontSize: 13,
            color: "#64748B",
            textAlign: "center",
            marginBottom: 20,
            lineHeight: 18,
          }}
        >
          Redirigiendo automáticamente...
        </Text>
        <ActivityIndicator size="small" color="#3B82F6" style={{ marginBottom: 20 }} />
        <Link href="/(tabs)/turno" asChild>
          <TouchableOpacity
            style={{
              backgroundColor: "#2563EB",
              paddingHorizontal: 24,
              paddingVertical: 12,
              borderRadius: 10,
              marginTop: 8,
            }}
          >
            <Text style={{ color: "#FFFFFF", fontWeight: "600" }}>
              Volver al inicio
            </Text>
          </TouchableOpacity>
        </Link>
      </View>
    </>
  );
}
