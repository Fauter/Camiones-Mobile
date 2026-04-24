// ============================================================
// TruckLog Mobile — Config Screen
// Email settings, employee management, theme toggle
// ============================================================

import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useSQLiteContext } from "expo-sqlite";
import FontAwesome from "@expo/vector-icons/FontAwesome";
import { useAuth } from "@/contexts/AuthContext";
import { useSync } from "@/contexts/SyncContext";
import { useTheme } from "@/contexts/ThemeContext";
import { Card, SectionTitle, Divider, Button, Input } from "@/components/ui";
import {
  getEmployees,
  createEmployee,
  deleteEmployee,
} from "@/db/repositories/userRepository";
import {
  getSettings,
  updateReportEmail,
} from "@/db/repositories/settingsRepository";
import { type User } from "@/db/schema";

export default function ConfigScreen() {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const { syncNow } = useSync();
  const { isDark, theme, setTheme } = useTheme();
  const isOwner = user?.userType === "owner";

  const [reportEmail, setReportEmail] = useState("");
  const [emailSaved, setEmailSaved] = useState(false);
  const [employees, setEmployees] = useState<User[]>([]);
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [newEmployee, setNewEmployee] = useState({
    name: "",
    lastname: "",
    username: "",
    password: "",
  });
  const [addingEmployee, setAddingEmployee] = useState(false);

  useEffect(() => {
    if (user) {
      loadData();
    }
  }, [user]);

  const loadData = async () => {
    if (!user) return;
    try {
      const settings = await getSettings(db, user.ownerId);
      setReportEmail(settings.report_email);

      if (user.userType === "owner") {
        const emps = await getEmployees(db, user.ownerId);
        setEmployees(emps);
      }
    } catch (error) {
      console.error("Error loading config:", error);
    }
  };

  const handleSaveEmail = async () => {
    if (!user || !isOwner) return;
    try {
      await updateReportEmail(db, user.ownerId, reportEmail);
      setEmailSaved(true);
      setTimeout(() => setEmailSaved(false), 2000);
      // Fire-and-forget: push settings to Supabase immediately
      syncNow().catch(() => {});
    } catch (error) {
      Alert.alert("Error", "No se pudo guardar el email");
    }
  };

  const handleAddEmployee = async () => {
    if (
      !newEmployee.name.trim() ||
      !newEmployee.lastname.trim() ||
      !newEmployee.username.trim() ||
      !newEmployee.password.trim()
    ) {
      Alert.alert("Error", "Complete todos los campos del empleado");
      return;
    }

    if (newEmployee.password.length < 4) {
      Alert.alert("Error", "La contraseña del empleado debe tener al menos 4 caracteres");
      return;
    }

    if (!user) return;
    setAddingEmployee(true);
    try {
      await createEmployee(db, user.ownerId, newEmployee);
      setNewEmployee({ name: "", lastname: "", username: "", password: "" });
      setShowAddEmployee(false);
      await loadData();
      // Fire-and-forget: push employee to Supabase immediately
      syncNow().catch(() => {});
      Alert.alert("✓ Empleado creado", "El operador ya puede iniciar sesión con su usuario");
    } catch (error: any) {
      Alert.alert("Error", error.message || "No se pudo crear el empleado");
    } finally {
      setAddingEmployee(false);
    }
  };

  const handleDeleteEmployee = (emp: User) => {
    Alert.alert(
      "Eliminar Empleado",
      `¿Eliminar a ${emp.name} ${emp.lastname}?`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteEmployee(db, emp.id, user!.ownerId);
              await loadData();
            } catch (error) {
              Alert.alert("Error", "No se pudo eliminar el empleado");
            }
          },
        },
      ]
    );
  };

  const themeOptions: { key: "light" | "dark" | "system"; label: string; icon: string }[] = [
    { key: "dark", label: "Oscuro", icon: "moon-o" },
    { key: "light", label: "Claro", icon: "sun-o" },
    { key: "system", label: "Sistema", icon: "mobile" },
  ];

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: isDark ? "#0F1419" : "#F8FAFC",
      }}
    >
      <StatusBar style={isDark ? "light" : "dark"} />

      {/* Header */}
      <SafeAreaView
        edges={["top"]}
        style={{
          backgroundColor: isDark ? "#1A1F2E" : "#FFFFFF",
          borderBottomWidth: 1,
          borderBottomColor: isDark ? "#2D3548" : "#E2E8F0",
        }}
      >
        <View style={{ paddingHorizontal: 20, paddingVertical: 16 }}>
          <Text
            style={{
              fontSize: 24,
              fontWeight: "800",
              color: isDark ? "#F1F5F9" : "#0F172A",
              letterSpacing: -0.3,
            }}
          >
            Configuración
          </Text>
          <Text
            style={{
              fontSize: 13,
              color: isDark ? "#64748B" : "#94A3B8",
              marginTop: 2,
            }}
          >
            {user?.userType === "owner"
              ? "Gestiona tu equipo y ajustes"
              : "Ajustes de la aplicación"}
          </Text>
        </View>
      </SafeAreaView>

      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Email de Reportes ── */}
        <Card>
          <SectionTitle
            title="Email de Reportes"
            subtitle={isOwner
              ? "Dirección donde se enviarán los informes"
              : "Consulta la dirección de envío de informes"
            }
          />
          <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-end" }}>
            <View style={{ flex: 1, opacity: isOwner ? 1 : 0.6 }}>
              <Input
                label=""
                placeholder="reportessanlorenzo@gmail.com"
                value={reportEmail}
                onChangeText={setReportEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                containerStyle={{ marginBottom: 0 }}
                editable={isOwner}
              />
            </View>
            {isOwner && (
              <TouchableOpacity
                onPress={handleSaveEmail}
                style={{
                  backgroundColor: emailSaved ? "#10B981" : "#2563EB",
                  width: 52,
                  height: 52,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                }}
                activeOpacity={0.7}
              >
                <FontAwesome
                  name={emailSaved ? "check" : "save"}
                  size={18}
                  color="#FFFFFF"
                />
              </TouchableOpacity>
            )}
          </View>
          {!isOwner && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 }}>
              <FontAwesome name="lock" size={11} color={isDark ? "#4A5568" : "#94A3B8"} />
              <Text style={{ fontSize: 11, color: isDark ? "#4A5568" : "#94A3B8" }}>
                Solo el dueño puede modificar este campo
              </Text>
            </View>
          )}
        </Card>

        {/* ── Gestión de Empleados (Owner Only) ── */}
        {isOwner && (
          <Card style={{ marginTop: 16 }}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <SectionTitle
                title="Operadores"
                subtitle={`${employees.length} empleado${
                  employees.length !== 1 ? "s" : ""
                } registrado${employees.length !== 1 ? "s" : ""}`}
              />
              <TouchableOpacity
                onPress={() => setShowAddEmployee(!showAddEmployee)}
                style={{
                  backgroundColor: showAddEmployee
                    ? "rgba(239, 68, 68, 0.12)"
                    : "rgba(59, 130, 246, 0.12)",
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  alignItems: "center",
                  justifyContent: "center",
                }}
                activeOpacity={0.7}
              >
                <FontAwesome
                  name={showAddEmployee ? "times" : "plus"}
                  size={16}
                  color={showAddEmployee ? "#EF4444" : "#3B82F6"}
                />
              </TouchableOpacity>
            </View>

            {/* Add Employee Form */}
            {showAddEmployee && (
              <View
                style={{
                  backgroundColor: isDark
                    ? "rgba(59, 130, 246, 0.05)"
                    : "rgba(59, 130, 246, 0.03)",
                  borderRadius: 12,
                  padding: 16,
                  marginBottom: 16,
                  borderWidth: 1,
                  borderColor: isDark
                    ? "rgba(59, 130, 246, 0.15)"
                    : "rgba(59, 130, 246, 0.1)",
                }}
              >
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "700",
                    color: isDark ? "#F1F5F9" : "#0F172A",
                    marginBottom: 12,
                  }}
                >
                  Nuevo Operador
                </Text>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Input
                      label="Nombre"
                      placeholder="Juan"
                      value={newEmployee.name}
                      onChangeText={(v) =>
                        setNewEmployee((prev) => ({ ...prev, name: v }))
                      }
                      autoCapitalize="words"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Input
                      label="Apellido"
                      placeholder="Pérez"
                      value={newEmployee.lastname}
                      onChangeText={(v) =>
                        setNewEmployee((prev) => ({ ...prev, lastname: v }))
                      }
                      autoCapitalize="words"
                    />
                  </View>
                </View>
                <Input
                  label="Usuario"
                  placeholder="jperez"
                  value={newEmployee.username}
                  onChangeText={(v) =>
                    setNewEmployee((prev) => ({ ...prev, username: v }))
                  }
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <Input
                  label="Contraseña"
                  placeholder="Mínimo 4 caracteres"
                  value={newEmployee.password}
                  onChangeText={(v) =>
                    setNewEmployee((prev) => ({ ...prev, password: v }))
                  }
                  secureTextEntry
                />
                <Button
                  title="Agregar Operador"
                  onPress={handleAddEmployee}
                  loading={addingEmployee}
                  icon={
                    !addingEmployee ? (
                      <FontAwesome name="user-plus" size={14} color="#FFFFFF" />
                    ) : undefined
                  }
                />
              </View>
            )}

            {/* Employee List */}
            {employees.length === 0 && !showAddEmployee ? (
              <View style={{ alignItems: "center", paddingVertical: 24 }}>
                <FontAwesome
                  name="users"
                  size={28}
                  color={isDark ? "#2D3548" : "#CBD5E1"}
                />
                <Text
                  style={{
                    fontSize: 13,
                    color: isDark ? "#4A5568" : "#94A3B8",
                    marginTop: 8,
                    textAlign: "center",
                  }}
                >
                  No hay operadores registrados.{"\n"}
                  Pulsa + para agregar uno.
                </Text>
              </View>
            ) : (
              employees.map((emp) => (
                <View
                  key={emp.id}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingVertical: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: isDark ? "#2D3548" : "#E2E8F0",
                  }}
                >
                  {/* Avatar */}
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 20,
                      backgroundColor: isDark
                        ? "rgba(59, 130, 246, 0.15)"
                        : "rgba(59, 130, 246, 0.1)",
                      alignItems: "center",
                      justifyContent: "center",
                      marginRight: 12,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 15,
                        fontWeight: "700",
                        color: "#3B82F6",
                      }}
                    >
                      {emp.name[0]}
                      {emp.lastname[0]}
                    </Text>
                  </View>

                  {/* Info */}
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 15,
                        fontWeight: "600",
                        color: isDark ? "#F1F5F9" : "#0F172A",
                      }}
                    >
                      {emp.name} {emp.lastname}
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        color: isDark ? "#64748B" : "#94A3B8",
                        marginTop: 1,
                      }}
                    >
                      @{emp.username}
                    </Text>
                  </View>

                  {/* Delete */}
                  <TouchableOpacity
                    onPress={() => handleDeleteEmployee(emp)}
                    style={{
                      padding: 8,
                    }}
                    activeOpacity={0.6}
                  >
                    <FontAwesome name="trash-o" size={18} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              ))
            )}
          </Card>
        )}

        {/* ── Tema ── */}
        <Card style={{ marginTop: 16 }}>
          <SectionTitle title="Apariencia" subtitle="Elige el tema visual" />
          <View style={{ flexDirection: "row", gap: 8 }}>
            {themeOptions.map((opt) => (
              <TouchableOpacity
                key={opt.key}
                onPress={() => setTheme(opt.key)}
                style={{
                  flex: 1,
                  paddingVertical: 14,
                  paddingHorizontal: 12,
                  borderRadius: 12,
                  alignItems: "center",
                  gap: 6,
                  backgroundColor:
                    theme === opt.key
                      ? isDark
                        ? "rgba(59, 130, 246, 0.15)"
                        : "rgba(59, 130, 246, 0.1)"
                      : isDark
                      ? "#1A1F2E"
                      : "#F1F5F9",
                  borderWidth: theme === opt.key ? 1.5 : 1,
                  borderColor:
                    theme === opt.key
                      ? "#3B82F6"
                      : isDark
                      ? "#2D3548"
                      : "#E2E8F0",
                }}
                activeOpacity={0.7}
              >
                <FontAwesome
                  name={opt.icon as any}
                  size={18}
                  color={
                    theme === opt.key
                      ? "#3B82F6"
                      : isDark
                      ? "#64748B"
                      : "#94A3B8"
                  }
                />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "600",
                    color:
                      theme === opt.key
                        ? "#3B82F6"
                        : isDark
                        ? "#94A3B8"
                        : "#475569",
                  }}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </Card>

        {/* App info */}
        <View
          style={{
            alignItems: "center",
            marginTop: 32,
            gap: 4,
          }}
        >
          <FontAwesome
            name="truck"
            size={20}
            color={isDark ? "#2D3548" : "#CBD5E1"}
          />
          <Text
            style={{
              color: isDark ? "#2D3548" : "#CBD5E1",
              fontSize: 11,
              letterSpacing: 1,
              marginTop: 4,
            }}
          >
            TRUCKLOG MOBILE v1.0.0
          </Text>
          <Text
            style={{
              color: isDark ? "#1A1F2E" : "#E2E8F0",
              fontSize: 10,
            }}
          >
            Offline-First · SQLite
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}
