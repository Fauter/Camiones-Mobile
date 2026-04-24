// ============================================================
// TruckLog Mobile — Turno Screen (v6 — Clean Header)
// Form + Shift Start/End + Keyboard Chaining + Live Report
// ============================================================

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Animated,
  FlatList,
  Dimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useSQLiteContext } from "expo-sqlite";
import * as Haptics from "expo-haptics";
import FontAwesome from "@expo/vector-icons/FontAwesome";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useSync } from "@/contexts/SyncContext";
import { useShift } from "@/contexts/ShiftContext";
import { Card, SectionTitle, Divider, Button, Input, StatusBadge } from "@/components/ui";
import { createRecord } from "@/db/repositories/recordRepository";
import { getRecordsByShift } from "@/db/repositories/shiftRepository";
import {
  exportRecordsToExcel,
  exportRecordsToCsv,
} from "@/services/exportService";
import {
  type Record as TruckRecord,
  type RecordFormData,
} from "@/db/schema";

const EMPTY_FORM: RecordFormData = {
  company: "",
  transport: "",
  plate: "",
  driver_lastname: "",
  container_type: "",
  container_qty: "",
  waste_type: "",
  remito_no: "",
  weight_in: "",
  observations: "",
};

function sanitizeNumeric(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

function isValidPositiveInt(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const n = Number(trimmed);
  return Number.isInteger(n) && n > 0;
}

export default function TurnoScreen() {
  const db = useSQLiteContext();
  const { user, logout } = useAuth();
  const { isDark } = useTheme();
  const { isOnline, isSyncing } = useSync();
  const { activeShift, isShiftLoading, startShift, endShift } = useShift();

  // ── Input Refs for keyboard chaining ──
  const companyRef = useRef<TextInput>(null);
  const transportRef = useRef<TextInput>(null);
  const plateRef = useRef<TextInput>(null);
  const driverRef = useRef<TextInput>(null);
  const containerTypeRef = useRef<TextInput>(null);
  const containerQtyRef = useRef<TextInput>(null);
  const wasteTypeRef = useRef<TextInput>(null);
  const remitoRef = useRef<TextInput>(null);
  const weightRef = useRef<TextInput>(null);
  const observationsRef = useRef<TextInput>(null);
  const scrollViewRef = useRef<ScrollView>(null);

  const [form, setForm] = useState<RecordFormData>({ ...EMPTY_FORM });
  const [errors, setErrors] = useState<Partial<Record<keyof RecordFormData, string>>>({});
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [reportRecords, setReportRecords] = useState<TruckRecord[]>([]);

  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTranslateY = useRef(new Animated.Value(-20)).current;

  const hasActiveShift = !!activeShift;

  // ── Keyboard-aware auto-scroll ──
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", () => {
      if (observationsRef.current?.isFocused()) {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }
    });
    return () => sub.remove();
  }, []);

  const showToast = (message: string) => {
    setSuccessToast(message);
    toastOpacity.setValue(0);
    toastTranslateY.setValue(-20);
    Animated.parallel([
      Animated.timing(toastOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      Animated.timing(toastTranslateY, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]).start();
    setTimeout(() => {
      Animated.parallel([
        Animated.timing(toastOpacity, { toValue: 0, duration: 300, useNativeDriver: true }),
        Animated.timing(toastTranslateY, { toValue: -20, duration: 300, useNativeDriver: true }),
      ]).start(() => setSuccessToast(null));
    }, 3000);
  };

  const updateField = (key: keyof RecordFormData, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => { const c = { ...prev }; delete c[key]; return c; });
    }
  };

  const updateNumericField = (key: keyof RecordFormData, value: string) => {
    updateField(key, sanitizeNumeric(value));
  };

  const validate = (): boolean => {
    const e: Partial<Record<keyof RecordFormData, string>> = {};
    if (!form.company.trim()) e.company = "Requerido";
    if (!form.transport.trim()) e.transport = "Requerido";
    if (!form.plate.trim()) e.plate = "Requerido";
    if (!form.driver_lastname.trim()) e.driver_lastname = "Requerido";
    if (!form.container_type.trim()) e.container_type = "Requerido";
    if (!isValidPositiveInt(form.container_qty)) e.container_qty = "Ingrese un número entero mayor a 0";
    if (!form.waste_type.trim()) e.waste_type = "Requerido";
    if (!form.remito_no.trim()) e.remito_no = "Requerido";
    if (!isValidPositiveInt(form.weight_in)) e.weight_in = "Ingrese un peso válido mayor a 0";

    setErrors(e);
    if (Object.keys(e).length > 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return false;
    }
    return true;
  };

  const handleRegister = () => {
    if (!hasActiveShift) return;
    if (!validate()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setShowConfirmModal(true);
  };

  const handleConfirm = async () => {
    if (!user || !activeShift || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const operatorName = `${user.name} ${user.lastname}`;
      const now = new Date().toISOString();
      await createRecord(db, operatorName, user.ownerId, activeShift.id, form, "pending", now);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setShowConfirmModal(false);
      setForm({ ...EMPTY_FORM });
      setErrors({});
      showToast("✓ Registro guardado");
    } catch (error: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Error", error.message || "Error al registrar");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenReport = async () => {
    if (!user || !activeShift) return;
    try {
      const dbRecords = await getRecordsByShift(db, activeShift.id);

      // Build a synthetic "preview" row from the current form state
      const hasFormData = Object.entries(form).some(
        ([key, val]) => key !== "observations" && val.trim() !== ""
      );

      if (hasFormData) {
        const previewRecord: TruckRecord = {
          id: -1, // sentinel — not persisted
          operator_name: `${user.name} ${user.lastname}`,
          timestamp: new Date().toISOString(),
          company: form.company.trim(),
          transport: form.transport.trim(),
          plate: form.plate.trim().toUpperCase(),
          driver_lastname: form.driver_lastname.trim(),
          container_type: form.container_type.trim(),
          container_qty: Number(form.container_qty) || 0,
          waste_type: form.waste_type.trim(),
          remito_no: form.remito_no.trim(),
          weight_in: Number(form.weight_in) || 0,
          observations: form.observations.trim(),
          status: "pending",
          owner_id: user.ownerId,
          shift_id: activeShift.id,
        };
        setReportRecords([previewRecord, ...dbRecords]);
      } else {
        setReportRecords(dbRecords);
      }

      setShowReportModal(true);
    } catch {
      Alert.alert("Error", "No se pudieron cargar los registros");
    }
  };

  const handleExportFormat = () => {
    if (isExporting || reportRecords.length === 0) return;
    Alert.alert("Formato de exportación", "Seleccioná el formato del archivo", [
      {
        text: "Excel (.xlsx)",
        onPress: () => handleExport("xlsx"),
      },
      {
        text: "CSV (.csv)",
        onPress: () => handleExport("csv"),
      },
      { text: "Cancelar", style: "cancel" },
    ]);
  };

  const handleExport = async (format: "xlsx" | "csv") => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const result =
        format === "csv"
          ? await exportRecordsToCsv(reportRecords)
          : await exportRecordsToExcel(reportRecords);
      if (result.success) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        Alert.alert("Aviso", result.message);
      }
    } catch (error: any) {
      Alert.alert("Error", error.message || "Error al exportar");
    } finally {
      setIsExporting(false);
    }
  };

  // ── Shift actions ──
  const handleStartShift = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    startShift();
  };

  const handleLogout = () => {
    Alert.alert(
      "Cerrar Sesión",
      "¿Estás seguro de que querés cerrar sesión?",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Cerrar Sesión",
          style: "destructive",
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            logout();
          },
        },
      ]
    );
  };

  const handleEndShift = () => {
    Alert.alert(
      "Finalizar Turno",
      "Al finalizar se generará el reporte Excel y se cerrará tu sesión.\n\n¿Estás seguro?",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Finalizar",
          style: "destructive",
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            endShift();
          },
        },
      ]
    );
  };

  const confirmData = [
    { label: "Empresa", value: form.company },
    { label: "Transporte", value: form.transport },
    { label: "Patente", value: form.plate.toUpperCase() },
    { label: "Apellido Chofer", value: form.driver_lastname },
    { label: "Tipo Contenedor", value: form.container_type },
    { label: "Cantidad Cont.", value: form.container_qty },
    { label: "Tipo Residuos", value: form.waste_type },
    { label: "N° Remito", value: form.remito_no },
    { label: "Observaciones", value: form.observations || "—" },
  ];

  return (
    <KeyboardAvoidingView 
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={0}
      style={{ flex: 1, backgroundColor: isDark ? "#0F1419" : "#F8FAFC" }}
    >
      <StatusBar style={isDark ? "light" : "dark"} />

      {/* Toast */}
      {successToast && (
        <Animated.View style={{
          position: "absolute", top: 100, left: 20, right: 20, zIndex: 999,
          opacity: toastOpacity, transform: [{ translateY: toastTranslateY }],
        }}>
          <View style={{
            backgroundColor: "#10B981", borderRadius: 12,
            paddingHorizontal: 20, paddingVertical: 14,
            flexDirection: "row", alignItems: "center", gap: 10,
            shadowColor: "#000", shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.3, shadowRadius: 12, elevation: 8,
          }}>
            <FontAwesome name="check-circle" size={18} color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "600", flex: 1 }}>{successToast}</Text>
          </View>
        </Animated.View>
      )}

      {/* ── Header ── */}
      <SafeAreaView edges={["top"]} style={{
        backgroundColor: isDark ? "#1A1F2E" : "#FFFFFF",
        borderBottomWidth: 1, borderBottomColor: isDark ? "#2D3548" : "#E2E8F0",
      }}>
        {/* Top row: Operator + Shift Action */}
        <View style={{
          flexDirection: "row", justifyContent: "space-between",
          alignItems: "center", paddingHorizontal: 20, paddingTop: 8, paddingBottom: 8,
        }}>
          <View style={{ flex: 1 }}>
            <Text style={{
              fontSize: 10, color: isDark ? "#4A5568" : "#94A3B8",
              textTransform: "uppercase", letterSpacing: 1.2, fontWeight: "600",
            }}>Operador</Text>
            <Text style={{
              fontSize: 17, fontWeight: "700", color: isDark ? "#F1F5F9" : "#0F172A", marginTop: 1,
            }}>{user?.name} {user?.lastname}</Text>
          </View>

          {/* Dynamic Shift Button */}
          {!hasActiveShift ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <TouchableOpacity
                onPress={handleStartShift}
                disabled={isShiftLoading}
                style={{
                  paddingHorizontal: 14, paddingVertical: 10,
                  borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 6,
                  backgroundColor: "#10B981",
                  opacity: isShiftLoading ? 0.5 : 1,
                }}
                activeOpacity={0.7}
              >
                <FontAwesome name="play" size={12} color="#FFFFFF" />
                <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700" }}>Empezar Turno</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleLogout}
                style={{
                  width: 42, height: 42, borderRadius: 10,
                  backgroundColor: isDark ? "rgba(148, 163, 184, 0.1)" : "rgba(148, 163, 184, 0.1)",
                  alignItems: "center", justifyContent: "center",
                }}
                activeOpacity={0.7}
              >
                <FontAwesome name="sign-out" size={16} color={isDark ? "#F87171" : "#DC2626"} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              onPress={handleEndShift}
              disabled={isShiftLoading}
              style={{
                paddingHorizontal: 14, paddingVertical: 10,
                borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 6,
                backgroundColor: "rgba(239, 68, 68, 0.12)",
                borderWidth: 1, borderColor: "rgba(239, 68, 68, 0.3)",
                opacity: isShiftLoading ? 0.5 : 1,
              }}
              activeOpacity={0.7}
            >
              <FontAwesome name="stop" size={12} color="#EF4444" />
              <Text style={{ color: "#EF4444", fontSize: 12, fontWeight: "700" }}>Finalizar Turno</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Bottom strip: Status only */}
        <View style={{
          flexDirection: "row", alignItems: "center", justifyContent: "flex-start",
          paddingHorizontal: 20, paddingBottom: 8,
        }}>
          <View style={{
            flexDirection: "row", alignItems: "center", gap: 4,
            backgroundColor: isOnline
              ? isDark ? "rgba(16,185,129,0.08)" : "rgba(16,185,129,0.06)"
              : isDark ? "rgba(239,68,68,0.08)" : "rgba(239,68,68,0.06)",
            paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10,
          }}>
            <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: isOnline ? "#10B981" : "#EF4444" }} />
            <Text style={{ fontSize: 9, color: isOnline ? "#10B981" : "#EF4444", fontWeight: "700", letterSpacing: 0.5 }}>
              {isSyncing ? "SYNC" : isOnline ? "ONLINE" : "OFFLINE"}
            </Text>
          </View>
        </View>
      </SafeAreaView>

      {/* Scrollable Content */}
      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }}
        style={{ flex: 1, backgroundColor: isDark ? "#0F1419" : "#F8FAFC" }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      >
          {/* ── Form blocked overlay when no shift ── */}
          <View
            style={{ opacity: hasActiveShift ? 1 : 0.5 }}
            pointerEvents={hasActiveShift ? "auto" : "none"}
          >
            <Card>
              <SectionTitle
                title="Registro de Carga"
                subtitle="Complete los datos del vehículo"
              />
              <Divider />

              {/* Row 1: Empresa ; Transporte */}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Input ref={companyRef} label="Empresa" placeholder="Logística..." value={form.company}
                    onChangeText={(v) => updateField("company", v)} autoCapitalize="words" error={errors.company}
                    returnKeyType="next" onSubmitEditing={() => transportRef.current?.focus()} blurOnSubmit={false} />
                </View>
                <View style={{ flex: 1 }}>
                  <Input ref={transportRef} label="Transporte" placeholder="Transporte..." value={form.transport}
                    onChangeText={(v) => updateField("transport", v)} autoCapitalize="words" error={errors.transport}
                    returnKeyType="next" onSubmitEditing={() => plateRef.current?.focus()} blurOnSubmit={false} />
                </View>
              </View>

              {/* Row 2: Patente ; Apellido Chofer */}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Input ref={plateRef} label="Patente" placeholder="Ej: AF 123 BK" value={form.plate}
                    onChangeText={(v) => updateField("plate", v)} autoCapitalize="characters" autoCorrect={false} error={errors.plate}
                    returnKeyType="next" onSubmitEditing={() => driverRef.current?.focus()} blurOnSubmit={false} />
                </View>
                <View style={{ flex: 1 }}>
                  <Input ref={driverRef} label="Apellido Chofer" placeholder="Pérez" value={form.driver_lastname}
                    onChangeText={(v) => updateField("driver_lastname", v)} autoCapitalize="words" error={errors.driver_lastname}
                    returnKeyType="next" onSubmitEditing={() => containerTypeRef.current?.focus()} blurOnSubmit={false} />
                </View>
              </View>

              {/* Row 3: Tipo Contenedor ; Cantidad */}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 2 }}>
                  <Input ref={containerTypeRef} label="Tipo Contenedor" placeholder="Ej: 5mt..." value={form.container_type}
                    onChangeText={(v) => updateField("container_type", v)} autoCapitalize="words" error={errors.container_type}
                    returnKeyType="next" onSubmitEditing={() => containerQtyRef.current?.focus()} blurOnSubmit={false} />
                </View>
                <View style={{ flex: 1 }}>
                  <Input ref={containerQtyRef} label="Cantidad" placeholder="0" value={form.container_qty}
                    onChangeText={(v) => updateNumericField("container_qty", v)} keyboardType="numeric" error={errors.container_qty}
                    returnKeyType="next" onSubmitEditing={() => wasteTypeRef.current?.focus()} blurOnSubmit={false} />
                </View>
              </View>

              {/* Row 4: Tipo Residuos */}
              <Input ref={wasteTypeRef} label="Tipo Residuos" placeholder="Tipo de residuo..." value={form.waste_type}
                onChangeText={(v) => updateField("waste_type", v)} autoCapitalize="sentences" error={errors.waste_type}
                returnKeyType="next" onSubmitEditing={() => remitoRef.current?.focus()} blurOnSubmit={false} />

              {/* Row 5: N° Remito ; Ingreso KG */}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Input ref={remitoRef} label="N° Remito" placeholder="Ej: 0001-..." value={form.remito_no}
                    onChangeText={(v) => updateField("remito_no", v)} autoCorrect={false} error={errors.remito_no}
                    returnKeyType="next" onSubmitEditing={() => weightRef.current?.focus()} blurOnSubmit={false} />
                </View>
                <View style={{ flex: 1 }}>
                  <Input ref={weightRef} label="Ingreso KG" placeholder="0" value={form.weight_in}
                    onChangeText={(v) => updateNumericField("weight_in", v)} keyboardType="numeric" error={errors.weight_in}
                    returnKeyType="next" onSubmitEditing={() => observationsRef.current?.focus()} blurOnSubmit={false} />
                </View>
              </View>

              {/* Row 6: Observaciones */}
              <Input ref={observationsRef} label="Observaciones (opcional)" placeholder="Notas adicionales..." value={form.observations}
                onChangeText={(v) => updateField("observations", v)} multiline
                style={{ textAlignVertical: "top", minHeight: 80 }} returnKeyType="done" blurOnSubmit={true} />

              {/* Buttons */}
              <View style={{ marginTop: 8, gap: 10 }}>
                <Button title="Registrar Carga" onPress={handleRegister}
                  icon={<FontAwesome name="save" size={16} color="#FFFFFF" />} />
                <Button title="Ver Reporte en Vivo" variant="outline" onPress={handleOpenReport}
                  icon={<FontAwesome name="table" size={14} color={isDark ? "#60A5FA" : "#2563EB"} />} />
              </View>
            </Card>
          </View>

          {/* ── No-shift message ── */}
          {!hasActiveShift && (
            <View style={{
              alignItems: "center", paddingVertical: 32, paddingHorizontal: 24, marginTop: 16,
            }}>
              <View style={{
                width: 80, height: 80, borderRadius: 40,
                backgroundColor: isDark ? "rgba(59,130,246,0.08)" : "rgba(59,130,246,0.06)",
                alignItems: "center", justifyContent: "center", marginBottom: 16,
              }}>
                <FontAwesome name="play-circle" size={36} color={isDark ? "#3B82F6" : "#93C5FD"} />
              </View>
              <Text style={{
                fontSize: 16, fontWeight: "700", color: isDark ? "#F1F5F9" : "#0F172A",
                textAlign: "center", marginBottom: 6,
              }}>
                Turno no iniciado
              </Text>
              <Text style={{
                fontSize: 13, color: isDark ? "#64748B" : "#94A3B8",
                textAlign: "center", lineHeight: 20,
              }}>
                Presioná <Text style={{ color: "#10B981", fontWeight: "700" }}>Empezar Turno</Text> para{"\n"}
                habilitar el registro de camiones.
              </Text>
            </View>
          )}
        </ScrollView>

      {/* ═══ CONFIRMATION MODAL ═══ */}
      <Modal visible={showConfirmModal} animationType="slide" transparent onRequestClose={() => setShowConfirmModal(false)}>
        <KeyboardAvoidingView 
          behavior={Platform.OS === "ios" ? "padding" : "height"} 
          keyboardVerticalOffset={0} 
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" }}
        >
          <SafeAreaView
            edges={["bottom"]}
            style={{
              backgroundColor: isDark ? "#1A1F2E" : "#FFFFFF",
              borderTopLeftRadius: 24, borderTopRightRadius: 24,
              maxHeight: Dimensions.get("window").height * 0.9,
              borderTopWidth: 1, borderColor: isDark ? "#2D3548" : "#E2E8F0",
              overflow: "hidden",
            }}
          >
            {/* ── Header (non-shrinkable) ── */}
            <View style={{
              flexDirection: "row", justifyContent: "space-between", alignItems: "center",
              paddingHorizontal: 24, paddingTop: 20, paddingBottom: 12,
              flexShrink: 0,
            }}>
              <View>
                <Text style={{ fontSize: 20, fontWeight: "800", color: isDark ? "#F1F5F9" : "#0F172A" }}>Confirmar Registro</Text>
                <Text style={{ fontSize: 13, color: isDark ? "#64748B" : "#94A3B8", marginTop: 2 }}>Revisá los datos antes de confirmar</Text>
              </View>
              <TouchableOpacity onPress={() => setShowConfirmModal(false)}
                style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: isDark ? "#232A3B" : "#F1F5F9", alignItems: "center", justifyContent: "center" }}>
                <FontAwesome name="times" size={16} color={isDark ? "#94A3B8" : "#64748B"} />
              </TouchableOpacity>
            </View>
            <Divider />

            {/* ── Scrollable data rows (shrinkable) ── */}
            <ScrollView
              style={{ flexShrink: 1, flexGrow: 0, paddingHorizontal: 24 }}
              showsVerticalScrollIndicator={false}
            >
              {confirmData.map((item, idx) => (
                <View key={item.label} style={{
                  flexDirection: "row", justifyContent: "space-between", alignItems: "center",
                  paddingVertical: 12, borderBottomWidth: idx < confirmData.length - 1 ? 1 : 0,
                  borderBottomColor: isDark ? "#232A3B" : "#F1F5F9",
                }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: isDark ? "#94A3B8" : "#64748B", width: "40%" }}>{item.label}</Text>
                  <Text style={{
                    fontSize: 15, flex: 1, textAlign: "right",
                    fontWeight: item.label === "Patente" ? "700" : "500",
                    color: isDark ? "#F1F5F9" : "#0F172A",
                  }}>{item.value}</Text>
                </View>
              ))}
            </ScrollView>

            {/* ── PESO TOTAL Highlight (non-shrinkable) ── */}
            <View style={{
              marginHorizontal: 24, marginTop: 4, marginBottom: 8,
              backgroundColor: isDark ? "rgba(59, 130, 246, 0.08)" : "rgba(59, 130, 246, 0.05)",
              borderRadius: 16, paddingVertical: 16, paddingHorizontal: 20,
              borderWidth: 1, borderColor: isDark ? "rgba(59, 130, 246, 0.2)" : "rgba(59, 130, 246, 0.12)",
              alignItems: "center",
              flexShrink: 0,
            }}>
              <Text style={{
                fontSize: 11, fontWeight: "700", color: isDark ? "#64748B" : "#94A3B8",
                textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 4,
              }}>Peso Total</Text>
              <Text style={{
                fontSize: 32, fontWeight: "900", color: "#3B82F6",
                fontVariant: ["tabular-nums"], letterSpacing: -0.5,
              }}>{form.weight_in || "0"} <Text style={{ fontSize: 18, fontWeight: "700" }}>KG</Text></Text>
            </View>

            {/* ── Action buttons (non-shrinkable, sticky footer) ── */}
            <View style={{
              flexDirection: "row", gap: 12, paddingHorizontal: 24, paddingVertical: 16,
              borderTopWidth: 1, borderTopColor: isDark ? "#2D3548" : "#E2E8F0",
              flexShrink: 0,
            }}>
              <View style={{ flex: 1 }}>
                <Button title="Corregir" variant="secondary" onPress={() => setShowConfirmModal(false)}
                  icon={<FontAwesome name="pencil" size={14} color={isDark ? "#F1F5F9" : "#0F172A"} />} />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="Confirmar" onPress={handleConfirm} loading={isSubmitting} disabled={isSubmitting}
                  icon={!isSubmitting ? <FontAwesome name="check" size={14} color="#FFFFFF" /> : undefined} />
              </View>
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>

      {/* ═══ LIVE REPORT MODAL ═══ */}
      <Modal visible={showReportModal} animationType="slide" onRequestClose={() => setShowReportModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={0} style={{ flex: 1 }}>
          <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: isDark ? "#0F1419" : "#F8FAFC" }}>
          {/* ── Header ── */}
          <View style={{
            backgroundColor: isDark ? "#1A1F2E" : "#FFFFFF",
            borderBottomWidth: 1, borderBottomColor: isDark ? "#2D3548" : "#E2E8F0",
            flexShrink: 0,
          }}>
            <View style={{
              flexDirection: "row", justifyContent: "space-between",
              alignItems: "center", paddingHorizontal: 20, paddingVertical: 14,
            }}>
              <View>
                <Text style={{ fontSize: 20, fontWeight: "800", color: isDark ? "#F1F5F9" : "#0F172A" }}>Reporte en Vivo</Text>
                <Text style={{ fontSize: 12, color: isDark ? "#64748B" : "#94A3B8", marginTop: 2 }}>
                  {reportRecords.length} registro{reportRecords.length !== 1 ? "s" : ""}
                  {reportRecords.some((r) => r.id === -1) ? " · 1 en vista previa" : ""}
                </Text>
              </View>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <TouchableOpacity onPress={handleExportFormat}
                  disabled={isExporting || reportRecords.length === 0}
                  style={{
                    backgroundColor: "#10B981", paddingHorizontal: 14, paddingVertical: 10,
                    borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 6,
                    opacity: isExporting || reportRecords.length === 0 ? 0.5 : 1,
                  }} activeOpacity={0.7}>
                  <FontAwesome name="download" size={14} color="#FFFFFF" />
                  <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700" }}>
                    {isExporting ? "Exportando..." : "Exportar"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setShowReportModal(false)} style={{
                  backgroundColor: isDark ? "#232A3B" : "#F1F5F9", width: 40, height: 40, borderRadius: 10,
                  alignItems: "center", justifyContent: "center",
                }}>
                  <FontAwesome name="times" size={16} color={isDark ? "#94A3B8" : "#64748B"} />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* ── Content ── */}
          {reportRecords.length === 0 ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <FontAwesome name="table" size={40} color={isDark ? "#2D3548" : "#CBD5E1"} />
              <Text style={{ color: isDark ? "#4A5568" : "#94A3B8", marginTop: 12, fontSize: 15 }}>Sin registros en este turno</Text>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator style={{ flex: 1 }}>
              <View>
                <View style={{
                  flexDirection: "row", backgroundColor: isDark ? "#1A1F2E" : "#E2E8F0",
                  borderBottomWidth: 2, borderBottomColor: isDark ? "#3B82F6" : "#2563EB",
                }}>
                  {TABLE_COLUMNS.map((col) => (
                    <View key={col.key} style={{ width: col.width, paddingHorizontal: 8, paddingVertical: 10 }}>
                      <Text style={{
                        fontSize: 10, fontWeight: "700", color: isDark ? "#94A3B8" : "#475569",
                        textTransform: "uppercase", letterSpacing: 0.3,
                      }}>{col.header}</Text>
                    </View>
                  ))}
                </View>
                <FlatList data={reportRecords} keyExtractor={(item) => item.id.toString()}
                  renderItem={({ item, index }) => {
                    const isPreview = item.id === -1;
                    const date = new Date(item.timestamp);
                    const rowBg = isPreview
                      ? isDark ? "rgba(59,130,246,0.12)" : "rgba(59,130,246,0.06)"
                      : index % 2 === 0
                        ? isDark ? "#0F1419" : "#FFFFFF"
                        : isDark ? "#151A24" : "#F8FAFC";
                    const cellValues: { [k: string]: string } = {
                      "#": isPreview ? "▶" : String(index + 1),
                      fecha: date.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit" }),
                      hora: date.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false }),
                      operador: item.operator_name, empresa: item.company, transporte: item.transport,
                      patente: item.plate, chofer: item.driver_lastname, contenedor: item.container_type,
                      cantidad: String(item.container_qty), residuos: item.waste_type,
                      remito: item.remito_no, peso: `${item.weight_in}`,
                      observaciones: item.observations || "—",
                    };
                    return (
                      <View style={{
                        flexDirection: "row", backgroundColor: rowBg,
                        borderBottomWidth: 1, borderBottomColor: isDark ? "#1A1F2E" : "#E2E8F0",
                        borderLeftWidth: isPreview ? 3 : 0, borderLeftColor: "#3B82F6",
                      }}>
                        {TABLE_COLUMNS.map((col) => (
                          <View key={col.key} style={{ width: col.width, paddingHorizontal: 8, paddingVertical: 9, justifyContent: "center" }}>
                            <Text style={{
                              fontSize: 12,
                              color: isPreview ? "#3B82F6" : isDark ? "#E2E8F0" : "#0F172A",
                              fontWeight: col.key === "patente" || col.key === "peso" ? "700" : isPreview ? "600" : "400",
                              fontStyle: isPreview ? "italic" : "normal",
                            }} numberOfLines={1}>{cellValues[col.key]}</Text>
                          </View>
                        ))}
                      </View>
                    );
                  }}
                />
              </View>
            </ScrollView>
          )}
        </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const TABLE_COLUMNS = [
  { key: "#", header: "#", width: 28 },
  { key: "fecha", header: "Fecha", width: 74 },
  { key: "hora", header: "Hora", width: 50 },
  { key: "operador", header: "Operador", width: 110 },
  { key: "empresa", header: "Empresa", width: 115 },
  { key: "transporte", header: "Transp.", width: 110 },
  { key: "patente", header: "Patente", width: 80 },
  { key: "chofer", header: "Chofer", width: 105 },
  { key: "contenedor", header: "Cont.", width: 95 },
  { key: "cantidad", header: "Cant.", width: 48 },
  { key: "residuos", header: "Residuos", width: 110 },
  { key: "remito", header: "Remito", width: 100 },
  { key: "peso", header: "KG", width: 60 },
  { key: "observaciones", header: "Obs.", width: 120 },
];
