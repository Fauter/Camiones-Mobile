// ============================================================
// TruckLog Mobile — Shift Context
// Manages active shift state, start/end lifecycle, and
// integrates with email/export services on shift close.
// Triggers cloud sync in background after shift closure.
// ============================================================

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from "react";
import { Alert } from "react-native";
import { useSQLiteContext } from "expo-sqlite";
import { useAuth } from "@/contexts/AuthContext";
import { useSync } from "@/contexts/SyncContext";
import { type Shift, type Record as TruckRecord } from "@/db/schema";
import {
  startShift as dbStartShift,
  closeShift as dbCloseShift,
  getActiveShift,
  markShiftPendingSend,
  getRecordsByShift,
} from "@/db/repositories/shiftRepository";
import {
  isOnline,
  trySendShiftReport,
} from "@/services/emailService";

interface ShiftContextType {
  /** The currently active (open) shift, or null if none */
  activeShift: Shift | null;
  /** True while restoring or starting/ending a shift */
  isShiftLoading: boolean;
  /** Starts a new shift for the current operator */
  startShift: () => Promise<void>;
  /** Ends the active shift: closes DB, sends report, logs out */
  endShift: () => Promise<void>;
}

const ShiftContext = createContext<ShiftContextType>({
  activeShift: null,
  isShiftLoading: true,
  startShift: async () => {},
  endShift: async () => {},
});

export function useShift() {
  return useContext(ShiftContext);
}

/**
 * Wraps Alert.alert in a Promise so we can `await` the user dismissal.
 */
function alertAsync(
  title: string,
  message: string,
  buttonText = "Aceptar"
): Promise<void> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [{ text: buttonText, onPress: () => resolve() }]);
  });
}

export function ShiftProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const { user, logout } = useAuth();
  const { syncNow } = useSync();
  const [activeShift, setActiveShift] = useState<Shift | null>(null);
  const [isShiftLoading, setIsShiftLoading] = useState(true);
  const endingRef = useRef(false); // Prevent double-end

  // ── Restore active shift on mount / user change ──
  useEffect(() => {
    restoreShift();
  }, [user]);

  const restoreShift = async () => {
    setIsShiftLoading(true);
    try {
      if (user) {
        const shift = await getActiveShift(db, user.userId);
        setActiveShift(shift);
      } else {
        setActiveShift(null);
      }
    } catch (error) {
      console.error("[ShiftContext] Error restoring shift:", error);
      setActiveShift(null);
    } finally {
      setIsShiftLoading(false);
    }
  };

  // ── Start Shift ──
  const startShift = useCallback(async () => {
    if (!user) return;
    setIsShiftLoading(true);
    try {
      const operatorName = `${user.name} ${user.lastname}`;
      const shift = await dbStartShift(
        db,
        user.userId,
        operatorName,
        user.ownerId
      );
      setActiveShift(shift);
      console.log(`[ShiftContext] ✓ Shift #${shift.id} started`);
    } catch (error: any) {
      console.error("[ShiftContext] Error starting shift:", error);
      Alert.alert("Error", error.message || "No se pudo iniciar el turno");
    } finally {
      setIsShiftLoading(false);
    }
  }, [db, user]);

  // ── End Shift ──
  const endShift = useCallback(async () => {
    if (!user || !activeShift || endingRef.current) return;
    endingRef.current = true;
    setIsShiftLoading(true);

    try {
      // 1. Close shift in DB (sets end_timestamp + status)
      const closedShift = await dbCloseShift(db, activeShift.id);

      // 2. Get all records for this shift
      const records: TruckRecord[] = await getRecordsByShift(
        db,
        activeShift.id
      );

      // 3. Attempt to send email report with Excel attachment
      let emailSent = false;
      let shared = false;
      let targetEmail = "";

      if (records.length > 0) {
        const online = await isOnline();

        if (online) {
          try {
            const result = await trySendShiftReport(
              db,
              closedShift,
              records,
              user.ownerId
            );
            emailSent = result.emailSent;
            shared = result.shared;
            targetEmail = result.targetEmail;
            console.log(
              `[ShiftContext] Shift #${closedShift.id} report: ${result.message}`
            );

            if (!emailSent && !shared) {
              await markShiftPendingSend(db, closedShift.id);
              console.log(
                `[ShiftContext] Shift #${closedShift.id} marked as pending_send`
              );
            }
          } catch (sendError) {
            console.error("[ShiftContext] Send report error:", sendError);
            await markShiftPendingSend(db, closedShift.id);
          }
        } else {
          // No connection — mark as pending_send for SyncEngine
          await markShiftPendingSend(db, closedShift.id);
          console.log(
            `[ShiftContext] Shift #${closedShift.id} marked as pending_send (offline)`
          );
        }
      }

      // 4. Fire cloud sync in background (non-blocking, fire-and-forget)
      syncNow().catch(() => {});

      // 5. Clear active shift state
      setActiveShift(null);

      // 6. Show final alert — logout happens AFTER user dismisses it
      if (emailSent) {
        await alertAsync(
          "✓ Turno Finalizado",
          `El reporte fue enviado a ${targetEmail}.`
        );
      } else if (shared) {
        await alertAsync(
          "✓ Turno Finalizado",
          "El reporte fue compartido manualmente."
        );
      } else if (records.length > 0) {
        await alertAsync(
          "✓ Turno Finalizado",
          "El reporte se enviará automáticamente cuando el dispositivo recupere conexión."
        );
      } else {
        await alertAsync(
          "✓ Turno Finalizado",
          "El turno se cerró correctamente (sin registros para enviar)."
        );
      }

      // 7. Logout the user (after alert dismissal)
      await logout();
      console.log(
        `[ShiftContext] ✓ Shift #${closedShift.id} ended. User logged out.`
      );
    } catch (error: any) {
      console.error("[ShiftContext] Error ending shift:", error);
      Alert.alert(
        "Error",
        error.message || "Error al finalizar el turno. Intentá de nuevo."
      );
    } finally {
      setIsShiftLoading(false);
      endingRef.current = false;
    }
  }, [db, user, activeShift, logout, syncNow]);

  return (
    <ShiftContext.Provider
      value={{
        activeShift,
        isShiftLoading,
        startShift,
        endShift,
      }}
    >
      {children}
    </ShiftContext.Provider>
  );
}
