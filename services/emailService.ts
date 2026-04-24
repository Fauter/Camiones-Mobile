// ============================================================
// TruckLog Mobile — Email Service (Shift-Based)
// Sends shift close reports via Brevo (ex Sendinblue) SMTP API
// with the Excel file attached as a standard base64 attachment.
// Fallback: If Brevo fails, generates the Excel and opens
// the system share sheet via expo-sharing.
// ============================================================

import NetInfo from "@react-native-community/netinfo";
import { type SQLiteDatabase } from "expo-sqlite";
import { type Shift, type Record as TruckRecord } from "@/db/schema";
import { getSettings } from "@/db/repositories/settingsRepository";
import { generateExcelFile, shareExcelFile } from "@/services/exportService";

// ── Brevo API Config ──
const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const BREVO_API_KEY =
  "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";
const BREVO_SENDER = {
  name: "TruckLog Reports",
  email: "reportessanlorenzo@gmail.com",
};

// ── Result type ──
export interface SendReportResult {
  emailSent: boolean;
  shared: boolean;
  targetEmail: string;
  message: string;
}

/**
 * Check internet connectivity
 */
export async function isOnline(): Promise<boolean> {
  const state = await NetInfo.fetch();
  return !!(state.isConnected && state.isInternetReachable);
}

/**
 * Build a descriptive file name for the Excel attachment.
 */
function buildExcelFileName(shift: Shift): string {
  const startDate = new Date(shift.start_timestamp);
  const dateStr = startDate
    .toLocaleDateString("es-AR", { year: "numeric", month: "2-digit", day: "2-digit" })
    .replace(/\//g, "-");
  return `TruckLog_Turno_${dateStr}`;
}

/**
 * Format a date for the email subject line.
 */
function formatSubjectDate(timestamp: string): string {
  const d = new Date(timestamp);
  return d.toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/**
 * Send a shift report via Brevo SMTP API with the Excel file attached.
 *
 * Flow:
 *   1. Validate target email from settings
 *   2. Generate Excel → base64
 *   3. Send via Brevo API (base64 as standard attachment)
 *   4. If Brevo fails and allowSharingFallback → open sharing dialog
 *
 * @param allowSharingFallback — If true, opens expo-sharing when Brevo fails.
 *        Should be 'true' for manual flows (endShift, historial) and
 *        'false' for silent SyncEngine background sweeps.
 */
export async function sendShiftReport(
  db: SQLiteDatabase,
  shift: Shift,
  records: TruckRecord[],
  ownerId: number,
  allowSharingFallback: boolean = false
): Promise<SendReportResult> {
  if (records.length === 0) {
    return { emailSent: false, shared: false, targetEmail: "", message: "Sin registros para exportar" };
  }

  // ── Step 1: Resolve target email ──
  let targetEmail = "";
  try {
    const settings = await getSettings(db, ownerId);
    targetEmail = settings.report_email?.trim() || "";
  } catch (error: any) {
    console.error(`[Brevo] Error reading settings for ownerId ${ownerId}:`, error);
  }

  if (!targetEmail) {
    console.error(`[Brevo] No report_email configured for ownerId: ${ownerId}`);
    return {
      emailSent: false,
      shared: false,
      targetEmail: "",
      message: "No hay email de destino configurado en Ajustes.",
    };
  }

  // ── Step 2: Generate Excel file + base64 ──
  const fileName = buildExcelFileName(shift);
  let excelBase64 = "";
  let excelUri = "";

  try {
    const generated = await generateExcelFile(records, fileName);
    excelBase64 = generated.base64;
    excelUri = generated.uri;
  } catch (error: any) {
    console.error(`[EmailService] Error generating Excel for Shift #${shift.id}:`, error);
    return { emailSent: false, shared: false, targetEmail, message: "Error al generar el archivo Excel" };
  }

  // ── Step 3: Send email with attachment via Brevo ──
  const subjectDate = formatSubjectDate(shift.start_timestamp);
  try {
    const payload = {
      sender: BREVO_SENDER,
      to: [{ email: targetEmail }],
      subject: `🚚 Reporte de Turno — ${shift.operator_name} — ${subjectDate}`,
      textContent:
        `Se adjunta el reporte detallado del turno finalizado.\n\nOperador: ${shift.operator_name}\nFecha: ${subjectDate}\nRegistros: ${records.length} camión(es)`,
      attachment: [
        {
          content: excelBase64,
          name: `${fileName}.xlsx`,
        },
      ],
    };

    const response = await fetch(BREVO_API_URL, {
      method: "POST",
      headers: {
        "api-key": BREVO_API_KEY,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (response.status === 201) {
      console.log(`[Brevo] ✓ Shift #${shift.id} report + Excel sent to ${targetEmail}`);
      return {
        emailSent: true,
        shared: false,
        targetEmail,
        message: "Reporte enviado por email con Excel adjunto",
      };
    }

    // Non-201: log error details but don't crash
    const responseText = await response.text();
    console.error(`[Brevo] API Error (Status ${response.status}):`, responseText);

    // ── Step 4: Sharing fallback (only if allowed) ──
    if (allowSharingFallback && excelUri) {
      try {
        await shareExcelFile(excelUri, `${fileName}.xlsx`);
        console.log(`[EmailService] ✓ Shift #${shift.id} shared via system dialog (Brevo fallback)`);
        return {
          emailSent: false,
          shared: true,
          targetEmail,
          message: "Reporte compartido manualmente (email no disponible)",
        };
      } catch (shareError) {
        console.warn("[EmailService] Sharing fallback also failed:", shareError);
      }
    }

    return {
      emailSent: false,
      shared: false,
      targetEmail,
      message: `Error del servidor de email (${response.status})`,
    };
  } catch (error: any) {
    console.error(`[Brevo] Fetch Exception for Shift #${shift.id}:`, error.message || error);

    // ── Sharing fallback on network error ──
    if (allowSharingFallback && excelUri) {
      try {
        await shareExcelFile(excelUri, `${fileName}.xlsx`);
        return {
          emailSent: false,
          shared: true,
          targetEmail,
          message: "Reporte compartido manualmente (sin conexión para email)",
        };
      } catch {
        // Both methods failed
      }
    }

    return {
      emailSent: false,
      shared: false,
      targetEmail,
      message: "Error de red al enviar el email",
    };
  }
}

/**
 * Attempt to send shift report: checks connectivity first.
 * If online → generates Excel + sends via Brevo (+ sharing fallback).
 * If offline → returns failure (caller should mark as pending_send).
 */
export async function trySendShiftReport(
  db: SQLiteDatabase,
  shift: Shift,
  records: TruckRecord[],
  ownerId: number
): Promise<SendReportResult> {
  const online = await isOnline();

  if (!online) {
    return {
      emailSent: false,
      shared: false,
      targetEmail: "",
      message: "Sin conexión a internet.",
    };
  }

  // Direct Brevo only — no sharing fallback
  return await sendShiftReport(db, shift, records, ownerId, false);
}
