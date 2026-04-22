// ============================================================
// TruckLog Mobile — Register Screen (Owner Only)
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
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useAuth } from "@/contexts/AuthContext";
import { Input, Button } from "@/components/ui";
import FontAwesome from "@expo/vector-icons/FontAwesome";

export default function RegisterScreen() {
  const { register } = useAuth();
  const [form, setForm] = useState({
    name: "",
    lastname: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const updateField = (key: string, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    // Clear error on edit
    if (errors[key]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  const validate = () => {
    const newErrors: Record<string, string> = {};

    if (!form.name.trim()) newErrors.name = "Ingrese su nombre";
    if (!form.lastname.trim()) newErrors.lastname = "Ingrese su apellido";

    if (!form.email.trim()) {
      newErrors.email = "Ingrese su email";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      newErrors.email = "Email inválido";
    }

    if (!form.password) {
      newErrors.password = "Ingrese una contraseña";
    } else if (form.password.length < 6) {
      newErrors.password = "Mínimo 6 caracteres";
    }

    if (form.password !== form.confirmPassword) {
      newErrors.confirmPassword = "Las contraseñas no coinciden";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleRegister = async () => {
    if (!validate()) return;

    setLoading(true);
    try {
      await register({
        name: form.name,
        lastname: form.lastname,
        email: form.email,
        password: form.password,
      });
      router.replace("/(tabs)/turno");
    } catch (error: any) {
      Alert.alert("Error", error.message || "Error al registrar");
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
            paddingHorizontal: 28,
            paddingVertical: 40,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Back Button */}
          <TouchableOpacity
            onPress={() => router.back()}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              marginBottom: 32,
              paddingVertical: 8,
            }}
          >
            <FontAwesome name="chevron-left" size={14} color="#3B82F6" />
            <Text
              style={{
                color: "#3B82F6",
                fontSize: 15,
                fontWeight: "600",
              }}
            >
              Volver al Login
            </Text>
          </TouchableOpacity>

          {/* Header */}
          <View style={{ marginBottom: 32 }}>
            <Text
              style={{
                fontSize: 28,
                fontWeight: "800",
                color: "#F1F5F9",
                letterSpacing: -0.5,
              }}
            >
              Crear Cuenta
            </Text>
            <Text
              style={{
                fontSize: 14,
                color: "#64748B",
                marginTop: 6,
                lineHeight: 20,
              }}
            >
              Registrate como Dueño para gestionar tu flota.{"\n"}
              Los operadores se crean desde Configuración.
            </Text>
          </View>

          {/* Register Form */}
          <View
            style={{
              backgroundColor: "#1A1F2E",
              borderRadius: 20,
              padding: 24,
              borderWidth: 1,
              borderColor: "#2D3548",
            }}
          >
            <View style={{ flexDirection: "row", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Input
                  label="Nombre"
                  placeholder="Juan"
                  value={form.name}
                  onChangeText={(v) => updateField("name", v)}
                  autoCapitalize="words"
                  error={errors.name}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Input
                  label="Apellido"
                  placeholder="Pérez"
                  value={form.lastname}
                  onChangeText={(v) => updateField("lastname", v)}
                  autoCapitalize="words"
                  error={errors.lastname}
                />
              </View>
            </View>

            <Input
              label="Email"
              placeholder="juan@empresa.com"
              value={form.email}
              onChangeText={(v) => updateField("email", v)}
              autoCapitalize="none"
              keyboardType="email-address"
              autoCorrect={false}
              error={errors.email}
            />

            <Input
              label="Contraseña"
              placeholder="Mínimo 6 caracteres"
              value={form.password}
              onChangeText={(v) => updateField("password", v)}
              secureTextEntry
              error={errors.password}
            />

            <Input
              label="Confirmar Contraseña"
              placeholder="Repita la contraseña"
              value={form.confirmPassword}
              onChangeText={(v) => updateField("confirmPassword", v)}
              secureTextEntry
              error={errors.confirmPassword}
            />

            <View style={{ marginTop: 8 }}>
              <Button
                title="Registrarse"
                onPress={handleRegister}
                loading={loading}
                icon={
                  !loading ? (
                    <FontAwesome
                      name="user-plus"
                      size={16}
                      color="#FFFFFF"
                    />
                  ) : undefined
                }
              />
            </View>
          </View>

          {/* Info */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              marginTop: 24,
              paddingHorizontal: 20,
            }}
          >
            <FontAwesome name="lock" size={12} color="#2D3548" />
            <Text
              style={{
                color: "#2D3548",
                fontSize: 11,
                textAlign: "center",
              }}
            >
              Tus datos se guardan localmente en el dispositivo
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
