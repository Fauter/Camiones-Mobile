// ============================================================
// TruckLog Mobile — Historial Screen (v2 — Accordion)
// Shifts displayed as time ranges with collapsible truck lists
// ============================================================

import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  RefreshControl,
  Alert,
  LayoutAnimation,
  Platform,
  UIManager,
  Dimensions,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useSQLiteContext } from "expo-sqlite";
import { useFocusEffect } from "expo-router";
import * as Haptics from "expo-haptics";
import FontAwesome from "@expo/vector-icons/FontAwesome";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { StatusBadge, Button, Divider } from "@/components/ui";
import {
  type Record as TruckRecord,
  type Shift,
} from "@/db/schema";
import {
  getShiftsByOwner,
  getRecordsByShift,
} from "@/db/repositories/shiftRepository";
import { getLegacyRecords } from "@/db/repositories/recordRepository";
import { sendShiftReport } from "@/services/emailService";
import { exportRecordsToExcel } from "@/services/exportService";

// Enable LayoutAnimation on Android
if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// ── Types ──
interface ShiftWithRecords extends Shift {
  records?: TruckRecord[];
  isLoading?: boolean;
}

export default function HistorialScreen() {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const { isDark } = useTheme();

  const [shifts, setShifts] = useState<ShiftWithRecords[]>([]);
  const [legacyRecords, setLegacyRecords] = useState<TruckRecord[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [isSending, setIsSending] = useState<number | null>(null); // shift id being sent
  const [selectedLegacyRecord, setSelectedLegacyRecord] = useState<TruckRecord | null>(null);

  // Load data whenever the tab gains focus
  useFocusEffect(
    useCallback(() => {
      console.log("[Historial] Foco ganado. Reseteando acordeones...");
      loadData();
    }, [user])
  );

  const loadData = async () => {
    if (!user) return;
    try {
      const [shiftsData, legacyData] = await Promise.all([
        getShiftsByOwner(db, user.ownerId, 200),
        getLegacyRecords(db, user.ownerId, 200),
      ]);

      // Auto-expand "open" shifts and load their records
      const openIds = new Set<number>();
      const shiftsWithRecords: ShiftWithRecords[] = [];

      for (const shift of shiftsData) {
        if (shift.status === "open") {
          openIds.add(shift.id);
          try {
            const records = await getRecordsByShift(db, shift.id);
            shiftsWithRecords.push({ ...shift, records });
          } catch {
            shiftsWithRecords.push({ ...shift, records: [] });
          }
        } else {
          shiftsWithRecords.push(shift);
        }
      }

      // Safety sort: open shifts always first, then newest first
      shiftsWithRecords.sort((a, b) => {
        if (a.status === "open" && b.status !== "open") return -1;
        if (a.status !== "open" && b.status === "open") return 1;
        return new Date(b.start_timestamp).getTime() - new Date(a.start_timestamp).getTime();
      });

      setShifts(shiftsWithRecords);
      setLegacyRecords(legacyData);
      // Solo expandir el turno en curso automáticamente, reseteará los estados visuales pasados
      setExpandedIds(openIds);
    } catch (error) {
      console.error("Error loading historial:", error);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  // ── Toggle accordion ──
  const toggleExpand = async (shift: ShiftWithRecords) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);

    const isCurrentlyExpanded = expandedIds.has(shift.id);

    if (isCurrentlyExpanded) {
      // Collapse
      setExpandedIds((prev) => {
        const next = new Set(prev);
        next.delete(shift.id);
        return next;
      });
    } else {
      // Expand — load records if not already loaded
      setExpandedIds((prev) => new Set([...prev, shift.id]));

      if (!shift.records) {
        // Mark loading
        setShifts((prev) =>
          prev.map((s) =>
            s.id === shift.id ? { ...s, isLoading: true } : s
          )
        );
        try {
          const records = await getRecordsByShift(db, shift.id);
          setShifts((prev) =>
            prev.map((s) =>
              s.id === shift.id ? { ...s, records, isLoading: false } : s
            )
          );
        } catch {
          setShifts((prev) =>
            prev.map((s) =>
              s.id === shift.id ? { ...s, records: [], isLoading: false } : s
            )
          );
        }
      }
    }
  };

  // ── Resend shift report ──
  const handleResendShift = async (shift: Shift) => {
    if (!user || isSending !== null) return;
    setIsSending(shift.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      const records = await getRecordsByShift(db, shift.id);

      if (records.length === 0) {
        Alert.alert("Aviso", "Este turno no tiene registros para enviar.");
        setIsSending(null);
        return;
      }

      const result = await sendShiftReport(db, shift, records, user.ownerId, false);

      if (result.emailSent) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Alert.alert("✓ Reporte Enviado", result.message);
        await loadData();
      } else {
        Alert.alert("Aviso", result.message);
      }
    } catch (error: any) {
      Alert.alert("Error", error.message || "Error al reenviar");
    } finally {
      setIsSending(null);
    }
  };

  // ── Re-export legacy records ──
  const handleExportLegacy = async () => {
    if (legacyRecords.length === 0) return;
    try {
      const result = await exportRecordsToExcel(legacyRecords, "TruckLog_Registros_Anteriores");
      if (result.success) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        Alert.alert("Aviso", result.message);
      }
    } catch (error: any) {
      Alert.alert("Error", error.message || "Error al exportar");
    }
  };

  // ── Time formatting helpers ──
  const fmtTime = (ts: string) => {
    const d = new Date(ts);
    return d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
  };

  const fmtDateShort = (ts: string) => {
    const d = new Date(ts);
    return d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" });
  };

  const fmtDateFull = (ts: string) => {
    const d = new Date(ts);
    return d.toLocaleDateString("es-AR", {
      weekday: "long", day: "numeric", month: "long", year: "numeric",
    });
  };

  const isSameDay = (ts1: string, ts2: string): boolean => {
    const d1 = new Date(ts1);
    const d2 = new Date(ts2);
    return (
      d1.getFullYear() === d2.getFullYear() &&
      d1.getMonth() === d2.getMonth() &&
      d1.getDate() === d2.getDate()
    );
  };

  /**
   * Build shift time range label.
   * Same day:  "08:00 - 16:30"
   * Cross-day: "15/04 22:00 - 16/04 06:00"
   */
  const getShiftTimeRange = (shift: Shift): string => {
    const startTime = fmtTime(shift.start_timestamp);

    if (!shift.end_timestamp) {
      return `${startTime} - En curso`;
    }

    const endTime = fmtTime(shift.end_timestamp);

    if (isSameDay(shift.start_timestamp, shift.end_timestamp)) {
      return `${startTime} - ${endTime}`;
    }

    // Cross-day: include date in both
    return `${fmtDateShort(shift.start_timestamp)} ${startTime} - ${fmtDateShort(shift.end_timestamp)} ${endTime}`;
  };

  // ── Count badges ──
  const totalShifts = shifts.length;
  const pendingSendCount = shifts.filter((s) => s.status === "pending_send").length;

  const isEmpty = shifts.length === 0 && legacyRecords.length === 0;

  return (
    <View style={{ flex: 1, backgroundColor: isDark ? "#0F1419" : "#F8FAFC" }}>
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
        <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 }}>
          <Text
            style={{
              fontSize: 24,
              fontWeight: "800",
              color: isDark ? "#F1F5F9" : "#0F172A",
              letterSpacing: -0.3,
            }}
          >
            Historial
          </Text>
          <Text
            style={{
              fontSize: 13,
              color: isDark ? "#64748B" : "#94A3B8",
              marginTop: 2,
            }}
          >
            {totalShifts} turno{totalShifts !== 1 ? "s" : ""}
            {pendingSendCount > 0 ? ` · ${pendingSendCount} pendiente${pendingSendCount !== 1 ? "s" : ""} de envío` : ""}
            {legacyRecords.length > 0 ? ` · ${legacyRecords.length} antiguo${legacyRecords.length !== 1 ? "s" : ""}` : ""}
          </Text>
        </View>
      </SafeAreaView>

      {/* Main Content */}
      {isEmpty ? (
        /* Empty State */
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 40 }}>
          <View
            style={{
              width: 120, height: 120, borderRadius: 60,
              backgroundColor: isDark ? "rgba(59, 130, 246, 0.06)" : "rgba(59, 130, 246, 0.04)",
              alignItems: "center", justifyContent: "center", marginBottom: 24,
            }}
          >
            <View
              style={{
                width: 80, height: 80, borderRadius: 40,
                backgroundColor: isDark ? "rgba(59, 130, 246, 0.1)" : "rgba(59, 130, 246, 0.07)",
                alignItems: "center", justifyContent: "center",
              }}
            >
              <FontAwesome name="clipboard" size={32} color={isDark ? "#3B82F6" : "#93C5FD"} />
            </View>
          </View>
          <Text style={{
            fontSize: 20, fontWeight: "800", color: isDark ? "#F1F5F9" : "#0F172A",
            marginBottom: 8, letterSpacing: -0.3,
          }}>
            Tu historial está vacío
          </Text>
          <Text style={{
            fontSize: 14, color: isDark ? "#64748B" : "#94A3B8",
            textAlign: "center", lineHeight: 22, marginBottom: 20,
          }}>
            Los turnos completados aparecerán aquí cuando{"\n"}
            finalices tu primer turno en la pestaña{" "}
            <Text style={{ fontWeight: "700", color: "#3B82F6" }}>Turno</Text>.
          </Text>
          <View style={{
            flexDirection: "row", alignItems: "center", gap: 6,
            backgroundColor: isDark ? "rgba(59, 130, 246, 0.08)" : "rgba(59, 130, 246, 0.06)",
            paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20,
          }}>
            <FontAwesome name="arrow-left" size={12} color="#3B82F6" />
            <Text style={{ fontSize: 12, fontWeight: "600", color: "#3B82F6" }}>
              Ir a Turno para comenzar
            </Text>
          </View>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 20 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#3B82F6" colors={["#3B82F6"]} />
          }
        >
          {/* ── Shifts Section ── */}
          {shifts.length > 0 && (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12, paddingHorizontal: 4 }}>
                <FontAwesome name="clock-o" size={14} color={isDark ? "#64748B" : "#94A3B8"} />
                <Text style={{
                  fontSize: 13, fontWeight: "700", color: isDark ? "#64748B" : "#94A3B8",
                  textTransform: "uppercase", letterSpacing: 0.8,
                }}>
                  Turnos
                </Text>
              </View>

              {shifts.map((shift) => {
                const isOpen = shift.status === "open";
                const isExpanded = expandedIds.has(shift.id);
                const records = shift.records || [];
                const displayCount = records.length > 0 ? records.length : shift.record_count;

                return (
                  <View
                    key={shift.id}
                    style={{
                      marginBottom: 10,
                      borderRadius: 14,
                      backgroundColor: isDark ? "#232A3B" : "#FFFFFF",
                      borderWidth: 1,
                      borderColor: isOpen
                        ? isDark ? "rgba(59, 130, 246, 0.35)" : "rgba(59, 130, 246, 0.25)"
                        : isDark ? "#2D3548" : "#E2E8F0",
                      borderLeftWidth: isOpen ? 3 : 1,
                      borderLeftColor: isOpen
                        ? "#3B82F6"
                        : isDark ? "#2D3548" : "#E2E8F0",
                      overflow: "hidden",
                    }}
                  >
                    {/* ── Shift Header (tappable) ── */}
                    <TouchableOpacity
                      onPress={() => toggleExpand(shift)}
                      activeOpacity={0.6}
                      style={{ padding: 16 }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center" }}>
                        {/* Left icon */}
                        <View
                          style={{
                            backgroundColor: isOpen
                              ? isDark ? "rgba(59, 130, 246, 0.15)" : "rgba(59, 130, 246, 0.1)"
                              : isDark ? "rgba(59, 130, 246, 0.08)" : "rgba(59, 130, 246, 0.05)",
                            borderRadius: 10,
                            width: 44,
                            height: 44,
                            alignItems: "center",
                            justifyContent: "center",
                            marginRight: 14,
                          }}
                        >
                          <FontAwesome
                            name={isOpen ? "play-circle" : "clock-o"}
                            size={18}
                            color="#3B82F6"
                          />
                        </View>

                        {/* Info */}
                        <View style={{ flex: 1 }}>
                          {/* Time range + badge */}
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <Text style={{
                              fontSize: 15, fontWeight: "700",
                              color: isDark ? "#F1F5F9" : "#0F172A",
                              fontVariant: ["tabular-nums"],
                            }}>
                              {getShiftTimeRange(shift)}
                            </Text>
                            <StatusBadge status={shift.status} />
                          </View>

                          {/* Operator + record count + date */}
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 }}>
                            <Text style={{ fontSize: 12, color: isDark ? "#64748B" : "#94A3B8" }}>
                              {shift.operator_name}
                            </Text>
                            <View style={{
                              backgroundColor: isDark ? "rgba(59,130,246,0.1)" : "rgba(59,130,246,0.06)",
                              paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8,
                            }}>
                              <Text style={{ fontSize: 10, fontWeight: "700", color: "#3B82F6" }}>
                                {displayCount} 🚚
                              </Text>
                            </View>
                            <Text style={{ fontSize: 11, color: isDark ? "#4A5568" : "#CBD5E1" }}>
                              · {fmtDateShort(shift.start_timestamp)}
                            </Text>
                          </View>
                        </View>

                        {/* Expand/collapse chevron */}
                        <FontAwesome
                          name={isExpanded ? "chevron-up" : "chevron-down"}
                          size={10}
                          color={isDark ? "#4A5568" : "#CBD5E1"}
                        />
                      </View>
                    </TouchableOpacity>

                    {/* ── Expanded content ── */}
                    {isExpanded && (
                      <View>
                        {/* Thin separator */}
                        <View style={{
                          height: 1,
                          backgroundColor: isDark ? "#2D3548" : "#E2E8F0",
                          marginHorizontal: 16,
                        }} />

                        {/* Shift info: Inicio / Fin */}
                        <View style={{
                          flexDirection: "row", paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 16,
                        }}>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 10, fontWeight: "600", color: isDark ? "#4A5568" : "#94A3B8", textTransform: "uppercase", letterSpacing: 0.5 }}>
                              Inicio
                            </Text>
                            <Text style={{ fontSize: 13, fontWeight: "600", color: isDark ? "#94A3B8" : "#475569", marginTop: 2 }}>
                              {fmtDateFull(shift.start_timestamp)} · {fmtTime(shift.start_timestamp)}
                            </Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 10, fontWeight: "600", color: isDark ? "#4A5568" : "#94A3B8", textTransform: "uppercase", letterSpacing: 0.5 }}>
                              Fin
                            </Text>
                            <Text style={{ fontSize: 13, fontWeight: "600", color: isDark ? "#94A3B8" : "#475569", marginTop: 2 }}>
                              {shift.end_timestamp
                                ? `${fmtDateFull(shift.end_timestamp)} · ${fmtTime(shift.end_timestamp)}`
                                : "En curso"}
                            </Text>
                          </View>
                        </View>

                        {/* Truck list */}
                        {shift.isLoading ? (
                          <View style={{ paddingVertical: 16, alignItems: "center", flexDirection: "row", justifyContent: "center", gap: 8 }}>
                            <ActivityIndicator size="small" color="#3B82F6" />
                            <Text style={{ color: isDark ? "#64748B" : "#94A3B8", fontSize: 12 }}>Cargando...</Text>
                          </View>
                        ) : records.length > 0 ? (
                          <View style={{
                            marginHorizontal: 12, marginBottom: 12, marginTop: 4,
                            backgroundColor: isDark ? "rgba(15, 20, 25, 0.5)" : "rgba(241, 245, 249, 0.7)",
                            borderRadius: 10, overflow: "hidden",
                          }}>
                            {records.map((record, idx) => (
                              <View
                                key={record.id}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  paddingVertical: 10,
                                  paddingHorizontal: 14,
                                  borderBottomWidth: idx < records.length - 1 ? 1 : 0,
                                  borderBottomColor: isDark ? "rgba(45, 53, 72, 0.5)" : "rgba(226, 232, 240, 0.7)",
                                }}
                              >
                                {/* Plate badge */}
                                <View style={{
                                  backgroundColor: isDark ? "rgba(59,130,246,0.1)" : "rgba(59,130,246,0.06)",
                                  paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, marginRight: 10,
                                }}>
                                  <Text style={{
                                    fontSize: 12, fontWeight: "800", color: "#3B82F6",
                                    letterSpacing: 0.3,
                                  }}>
                                    {record.plate}
                                  </Text>
                                </View>

                                {/* Details */}
                                <View style={{ flex: 1 }}>
                                  <Text style={{ fontSize: 13, fontWeight: "500", color: isDark ? "#E2E8F0" : "#0F172A" }} numberOfLines={1}>
                                    {record.company} · {record.transport}
                                  </Text>
                                  <Text style={{ fontSize: 11, color: isDark ? "#4A5568" : "#94A3B8", marginTop: 1 }} numberOfLines={1}>
                                    {record.driver_lastname} · {record.container_type} x{record.container_qty} · Rem. {record.remito_no}
                                  </Text>
                                </View>

                                {/* Weight */}
                                <Text style={{
                                  fontSize: 13, fontWeight: "700",
                                  color: isDark ? "#94A3B8" : "#475569",
                                  marginLeft: 8,
                                }}>
                                  {record.weight_in} <Text style={{ fontSize: 10, fontWeight: "600" }}>KG</Text>
                                </Text>
                              </View>
                            ))}
                          </View>
                        ) : (
                          <View style={{ paddingVertical: 14, alignItems: "center" }}>
                            <Text style={{ color: isDark ? "#4A5568" : "#94A3B8", fontSize: 12 }}>
                              Sin registros
                            </Text>
                          </View>
                        )}

                        {/* Resend button (only for closed/pending_send with records) */}
                        {shift.status !== "open" && records.length > 0 && (
                          <View style={{ paddingHorizontal: 12, paddingBottom: 12, paddingTop: 0 }}>
                            <TouchableOpacity
                              onPress={() => handleResendShift(shift)}
                              disabled={isSending !== null}
                              activeOpacity={0.7}
                              style={{
                                flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
                                paddingVertical: 10, borderRadius: 10,
                                backgroundColor: shift.status === "pending_send"
                                  ? "#2563EB"
                                  : isDark ? "rgba(59,130,246,0.08)" : "rgba(59,130,246,0.05)",
                                opacity: isSending !== null ? 0.5 : 1,
                              }}
                            >
                              <FontAwesome
                                name="send"
                                size={11}
                                color={shift.status === "pending_send" ? "#FFFFFF" : "#3B82F6"}
                              />
                              <Text style={{
                                fontSize: 12, fontWeight: "700",
                                color: shift.status === "pending_send" ? "#FFFFFF" : "#3B82F6",
                              }}>
                                {isSending === shift.id ? "Enviando..." : shift.status === "pending_send" ? "Enviar Reporte" : "Reenviar Reporte"}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    )}
                  </View>
                );
              })}
            </>
          )}

          {/* ── Legacy Records Section ── */}
          {legacyRecords.length > 0 && (
            <>
              <View style={{
                flexDirection: "row", alignItems: "center", justifyContent: "space-between",
                marginTop: shifts.length > 0 ? 20 : 0, marginBottom: 12, paddingHorizontal: 4,
              }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <FontAwesome name="archive" size={12} color={isDark ? "#4A5568" : "#94A3B8"} />
                  <Text style={{
                    fontSize: 11, fontWeight: "700", color: isDark ? "#4A5568" : "#94A3B8",
                    textTransform: "uppercase", letterSpacing: 0.8,
                  }}>
                    Registros anteriores (Sin Turno)
                  </Text>
                </View>
                <TouchableOpacity onPress={handleExportLegacy} activeOpacity={0.7}
                  style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <FontAwesome name="download" size={11} color={isDark ? "#4A5568" : "#94A3B8"} />
                  <Text style={{ fontSize: 10, fontWeight: "600", color: isDark ? "#4A5568" : "#94A3B8" }}>Exportar</Text>
                </TouchableOpacity>
              </View>

              {legacyRecords.map((record) => (
                <TouchableOpacity
                  key={record.id}
                  onPress={() => setSelectedLegacyRecord(record)}
                  activeOpacity={0.6}
                  style={{
                    backgroundColor: isDark ? "#1A1F2E" : "#FAFAFA",
                    borderRadius: 10,
                    paddingVertical: 12,
                    paddingHorizontal: 14,
                    marginBottom: 6,
                    borderWidth: 1,
                    borderColor: isDark ? "#232A3B" : "#E2E8F0",
                    flexDirection: "row",
                    alignItems: "center",
                  }}
                >
                  <View style={{
                    backgroundColor: isDark ? "rgba(245,158,11,0.08)" : "rgba(245,158,11,0.06)",
                    paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, marginRight: 10,
                  }}>
                    <Text style={{ fontSize: 12, fontWeight: "800", color: "#F59E0B", letterSpacing: 0.3 }}>
                      {record.plate}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: "500", color: isDark ? "#94A3B8" : "#475569" }} numberOfLines={1}>
                      {record.company} · {record.transport}
                    </Text>
                    <Text style={{ fontSize: 11, color: isDark ? "#4A5568" : "#CBD5E1", marginTop: 1 }}>
                      {fmtDateShort(record.timestamp)} {fmtTime(record.timestamp)}
                    </Text>
                  </View>
                  <FontAwesome name="chevron-right" size={8} color={isDark ? "#2D3548" : "#CBD5E1"} />
                </TouchableOpacity>
              ))}
            </>
          )}
        </ScrollView>
      )}

      {/* ══════════════════════════════════════════════════════
          LEGACY RECORD DETAIL MODAL (kept as modal — simple detail)
          ══════════════════════════════════════════════════════ */}
      <Modal
        visible={!!selectedLegacyRecord}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedLegacyRecord(null)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0, 0, 0, 0.6)", justifyContent: "flex-end" }}>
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
            {selectedLegacyRecord && (
              <>
                {/* ── Header (non-shrinkable) ── */}
                <View style={{
                  flexDirection: "row", justifyContent: "space-between", alignItems: "center",
                  paddingHorizontal: 24, paddingTop: 20, paddingBottom: 12,
                  flexShrink: 0,
                }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 22, fontWeight: "800", color: "#F59E0B", letterSpacing: 0.5 }}>
                      {selectedLegacyRecord.plate}
                    </Text>
                    <Text style={{ fontSize: 13, color: isDark ? "#64748B" : "#94A3B8", marginTop: 4 }}>
                      Registro anterior · {fmtDateFull(selectedLegacyRecord.timestamp)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setSelectedLegacyRecord(null)}
                    style={{
                      width: 36, height: 36, borderRadius: 18,
                      backgroundColor: isDark ? "#232A3B" : "#F1F5F9",
                      alignItems: "center", justifyContent: "center",
                    }}
                  >
                    <FontAwesome name="times" size={16} color={isDark ? "#94A3B8" : "#64748B"} />
                  </TouchableOpacity>
                </View>
                <Divider />

                {/* ── Scrollable detail rows (shrinkable) ── */}
                <ScrollView
                  style={{ flexShrink: 1, flexGrow: 0, paddingHorizontal: 24 }}
                  showsVerticalScrollIndicator={false}
                >
                  <DetailRow label="Operador" value={selectedLegacyRecord.operator_name} isDark={isDark} />
                  <DetailRow label="Empresa" value={selectedLegacyRecord.company} isDark={isDark} />
                  <DetailRow label="Transporte" value={selectedLegacyRecord.transport} isDark={isDark} />
                  <DetailRow label="Patente" value={selectedLegacyRecord.plate} isDark={isDark} highlight />
                  <DetailRow label="Apellido Chofer" value={selectedLegacyRecord.driver_lastname} isDark={isDark} />
                  <DetailRow label="Tipo Contenedor" value={selectedLegacyRecord.container_type} isDark={isDark} />
                  <DetailRow label="Cantidad Cont." value={String(selectedLegacyRecord.container_qty)} isDark={isDark} />
                  <DetailRow label="Tipo Residuos" value={selectedLegacyRecord.waste_type} isDark={isDark} />
                  <DetailRow label="N° Remito" value={selectedLegacyRecord.remito_no} isDark={isDark} />
                  <DetailRow label="Ingreso KG" value={`${selectedLegacyRecord.weight_in} kg`} isDark={isDark} highlight />
                  <DetailRow label="Observaciones" value={selectedLegacyRecord.observations || "—"} isDark={isDark} last />
                </ScrollView>

                {/* ── Close button (non-shrinkable, sticky footer) ── */}
                <View style={{
                  paddingHorizontal: 24, paddingVertical: 20,
                  borderTopWidth: 1, borderTopColor: isDark ? "#2D3548" : "#E2E8F0",
                  flexShrink: 0,
                }}>
                  <Button title="Cerrar" variant="secondary" onPress={() => setSelectedLegacyRecord(null)} />
                </View>
              </>
            )}
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}

// ── Detail Row Sub-Component ──
function DetailRow({
  label,
  value,
  isDark,
  highlight = false,
  last = false,
}: {
  label: string;
  value: string;
  isDark: boolean;
  highlight?: boolean;
  last?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 13,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: isDark ? "#232A3B" : "#F1F5F9",
      }}
    >
      <Text
        style={{
          fontSize: 13,
          fontWeight: "600",
          color: isDark ? "#94A3B8" : "#64748B",
          width: "40%",
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          fontSize: 15,
          fontWeight: highlight ? "700" : "500",
          color: highlight
            ? "#3B82F6"
            : isDark
            ? "#F1F5F9"
            : "#0F172A",
          flex: 1,
          textAlign: "right",
        }}
      >
        {value}
      </Text>
    </View>
  );
}
