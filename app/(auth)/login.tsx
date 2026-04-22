// ============================================================
// TruckLog Mobile — Login Screen
// Industrial modern design with hybrid login
// ============================================================

import React, { useState } from "react";
import {
  View,
  Text,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TouchableOpacity,
  Alert,
} from "react-native";
import { Link, router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useAuth } from "@/contexts/AuthContext";
import { Input, Button } from "@/components/ui";
import FontAwesome from "@expo/vector-icons/FontAwesome";

export default function LoginScreen() {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});

  const validate = () => {
    const newErrors: { identifier?: string; password?: string } = {};
    if (!identifier.trim()) {
      newErrors.identifier = "Ingrese su email o nombre de usuario";
    }
    if (!password) {
      newErrors.password = "Ingrese su contraseña";
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleLogin = async () => {
    if (!validate()) return;

    setLoading(true);
    try {
      await login(identifier, password);
      router.replace("/(tabs)/turno");
    } catch (error: any) {
      Alert.alert("Error", error.message || "Error al iniciar sesión");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#0F1419" }}>
      <StatusBar style="light" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            paddingHorizontal: 28,
            paddingVertical: 40,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Logo & Branding */}
          <View style={{ alignItems: "center", marginBottom: 48 }}>
            <View
              style={{
                width: 80,
                height: 80,
                borderRadius: 20,
                backgroundColor: "#1A1F2E",
                borderWidth: 1,
                borderColor: "#2D3548",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: 20,
                shadowColor: "#2563EB",
                shadowOffset: { width: 0, height: 0 },
                shadowOpacity: 0.3,
                shadowRadius: 20,
                elevation: 10,
              }}
            >
              <FontAwesome name="truck" size={36} color="#3B82F6" />
            </View>
            <Text
              style={{
                fontSize: 32,
                fontWeight: "800",
                color: "#F1F5F9",
                letterSpacing: -0.5,
              }}
            >
              San Lorenzo
            </Text>
            <Text
              style={{
                fontSize: 14,
                color: "#64748B",
                marginTop: 4,
                letterSpacing: 2,
                textTransform: "uppercase",
              }}
            >
              Gestión de Camiones
            </Text>
          </View>

          {/* Login Form */}
          <View
            style={{
              backgroundColor: "#1A1F2E",
              borderRadius: 20,
              padding: 24,
              borderWidth: 1,
              borderColor: "#2D3548",
            }}
          >
            <Text
              style={{
                fontSize: 20,
                fontWeight: "700",
                color: "#F1F5F9",
                marginBottom: 4,
              }}
            >
              Iniciar Sesión
            </Text>
            <Text
              style={{
                fontSize: 13,
                color: "#64748B",
                marginBottom: 24,
              }}
            >
              Email para dueños · Username para operadores
            </Text>

            <Input
              label="Email o Usuario"
              placeholder="correo@empresa.com o usuario"
              value={identifier}
              onChangeText={setIdentifier}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              error={errors.identifier}
            />

            <View>
              <Input
                label="Contraseña"
                placeholder="••••••••"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                error={errors.password}
              />
              <TouchableOpacity
                onPress={() => setShowPassword(!showPassword)}
                style={{
                  position: "absolute",
                  right: 16,
                  top: 32,
                  padding: 8,
                }}
              >
                <FontAwesome
                  name={showPassword ? "eye-slash" : "eye"}
                  size={18}
                  color="#64748B"
                />
              </TouchableOpacity>
            </View>

            <View style={{ marginTop: 8 }}>
              <Button
                title="Ingresar"
                onPress={handleLogin}
                loading={loading}
                icon={
                  !loading ? (
                    <FontAwesome name="sign-in" size={18} color="#FFFFFF" />
                  ) : undefined
                }
              />
            </View>
          </View>

          {/* Register Link */}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "center",
              alignItems: "center",
              marginTop: 24,
              gap: 4,
            }}
          >
            <Text style={{ color: "#64748B", fontSize: 14 }}>
              ¿Primera vez?
            </Text>
            <Link href="/(auth)/register" asChild>
              <TouchableOpacity>
                <Text
                  style={{
                    color: "#3B82F6",
                    fontSize: 14,
                    fontWeight: "700",
                  }}
                >
                  Crear cuenta de Dueño
                </Text>
              </TouchableOpacity>
            </Link>
          </View>

          {/* Version */}
          <Text
            style={{
              textAlign: "center",
              color: "#2D3548",
              fontSize: 11,
              marginTop: 40,
              letterSpacing: 1,
            }}
          >
            v1.0.0 · Offline-First
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
