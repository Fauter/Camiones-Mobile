// ============================================================
// TruckLog Mobile — Export Service
// Generates .xlsx and .csv files, shares via expo-sharing
// Uses the new expo-file-system (SDK 54) File/Paths API
// Uses xlsx-js-style for cell-level styling (fill, font, border)
// ============================================================

import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import XLSX from "xlsx-js-style";
import { type Record as TruckRecord } from "@/db/schema";

// ── Style types (xlsx-js-style uses `any` for cell.s, so we define our own) ──

interface CellFill {
  fgColor: { rgb: string };
  patternType: string;
}
interface CellFont {
  bold?: boolean;
  color?: { rgb: string };
  sz?: number;
  name?: string;
}
interface BorderEdge {
  style: string;
  color: { rgb: string };
}
interface CellBorder {
  top?: BorderEdge;
  bottom?: BorderEdge;
  left?: BorderEdge;
  right?: BorderEdge;
}

// ── Color palette ──

/** Green group: Fecha y Hora, Empresa, Chofer, Tipo Residuo, Ingreso KG */
const GREEN_FILL: CellFill = {
  fgColor: { rgb: "E2EFDB" },
  patternType: "solid",
};

/** Yellow group: Transporte, Patente, Tipo container, Cant., N° Remito, Observaciones */
const YELLOW_FILL: CellFill = {
  fgColor: { rgb: "FFF2CD" },
  patternType: "solid",
};

/** Header row: strong green that stands out from the lighter data fills */
const HEADER_FILL: CellFill = {
  fgColor: { rgb: "A9D08E" },
  patternType: "solid",
};

// ── Column definitions (strict order) ──

interface ColumnDef {
  header: string;
  key: string;
  fill: CellFill;
  /** Minimum width (in characters) for auto-fit base */
  minWidth: number;
}

const COLUMNS: ColumnDef[] = [
  { header: "Fecha y Hora",   key: "fechaHora",     fill: GREEN_FILL,  minWidth: 18 },
  { header: "Empresa",        key: "empresa",       fill: GREEN_FILL,  minWidth: 20 },
  { header: "Transporte",     key: "transporte",    fill: YELLOW_FILL, minWidth: 18 },
  { header: "Patente",        key: "patente",       fill: YELLOW_FILL, minWidth: 12 },
  { header: "Chofer",         key: "chofer",        fill: GREEN_FILL,  minWidth: 18 },
  { header: "Tipo container", key: "tipoContainer", fill: YELLOW_FILL, minWidth: 16 },
  { header: "Cant.",          key: "cantidad",      fill: YELLOW_FILL, minWidth: 8  },
  { header: "Tipo Residuo",   key: "tipoResiduo",   fill: GREEN_FILL,  minWidth: 18 },
  { header: "N° Remito",      key: "remito",        fill: YELLOW_FILL, minWidth: 14 },
  { header: "Ingreso KG",     key: "ingresoKG",     fill: GREEN_FILL,  minWidth: 12 },
  { header: "Observaciones",  key: "observaciones", fill: YELLOW_FILL, minWidth: 24 },
];

// ── Style presets ──

const HEADER_FONT: CellFont = {
  bold: true,
  color: { rgb: "FFFFFF" },
  sz: 11,
  name: "Calibri",
};

const DATA_FONT: CellFont = {
  color: { rgb: "000000" },
  sz: 10,
  name: "Calibri",
};

const THIN_BORDER: CellBorder = {
  top:    { style: "thin", color: { rgb: "D0D0D0" } },
  bottom: { style: "thin", color: { rgb: "D0D0D0" } },
  left:   { style: "thin", color: { rgb: "D0D0D0" } },
  right:  { style: "thin", color: { rgb: "D0D0D0" } },
};

// ── Helpers ──

/**
 * Format a timestamp string into DD/MM/YYYY HH:mm
 */
function formatDateHour(timestamp: string): string {
  const d = new Date(timestamp);
  const day   = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year  = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, "0");
  const mins  = String(d.getMinutes()).padStart(2, "0");
  return `${day}/${month}/${year} ${hours}:${mins}`;
}

/**
 * Build export row values for a single record, following COLUMNS order.
 */
function buildRowValues(r: TruckRecord): (string | number)[] {
  return [
    formatDateHour(r.timestamp),        // Fecha y Hora
    r.company || "",                     // Empresa
    r.transport || "",                   // Transporte
    r.plate || "",                       // Patente
    r.driver_lastname || "",             // Chofer
    r.container_type || "",              // Tipo container
    typeof r.container_qty === "number" ? r.container_qty : Number(r.container_qty) || 0, // Cant.
    r.waste_type || "",                  // Tipo Residuo
    r.remito_no || "",                   // N° Remito
    typeof r.weight_in === "number" ? r.weight_in : Number(r.weight_in) || 0,             // Ingreso KG (number!)
    r.observations || "",                // Observaciones
  ];
}

/**
 * Calculate optimal column widths based on header + data content.
 */
function calculateColumnWidths(
  records: TruckRecord[]
): XLSX.ColInfo[] {
  // Start with column header lengths or minWidth
  const widths = COLUMNS.map((col) =>
    Math.max(col.header.length, col.minWidth)
  );

  // Expand to the widest data value in each column
  for (const r of records) {
    const values = buildRowValues(r);
    for (let i = 0; i < values.length; i++) {
      const len = String(values[i]).length;
      if (len + 2 > widths[i]) widths[i] = len + 2; // +2 for padding
    }
  }

  return widths.map((w) => ({ wch: w }));
}

/**
 * Build a fully styled XLSX workbook from records.
 */
function buildStyledWorkbook(records: TruckRecord[]): XLSX.WorkBook {
  const ws: XLSX.WorkSheet = {};
  const totalCols = COLUMNS.length;
  const totalRows = records.length + 1; // +1 for header

  // ── Header row (row 0) ──
  for (let c = 0; c < totalCols; c++) {
    const col = COLUMNS[c];
    const cellRef = XLSX.utils.encode_cell({ r: 0, c });
    ws[cellRef] = {
      v: col.header,
      t: "s",
      s: {
        fill: HEADER_FILL,
        font: HEADER_FONT,
        border: THIN_BORDER,
        alignment: { horizontal: "center", vertical: "center", wrapText: true },
      },
    };
  }

  // ── Data rows ──
  for (let rowIdx = 0; rowIdx < records.length; rowIdx++) {
    const values = buildRowValues(records[rowIdx]);
    const excelRow = rowIdx + 1; // 0-based; row 0 is headers

    for (let c = 0; c < totalCols; c++) {
      const col = COLUMNS[c];
      const cellRef = XLSX.utils.encode_cell({ r: excelRow, c });
      const value = values[c];
      const isNumber = typeof value === "number";

      ws[cellRef] = {
        v: value,
        t: isNumber ? "n" : "s",
        s: {
          fill: col.fill,
          font: DATA_FONT,
          border: THIN_BORDER,
          alignment: {
            horizontal: isNumber ? "right" : "left",
            vertical: "center",
          },
        },
      };
    }
  }

  // ── Sheet range ──
  ws["!ref"] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: totalRows - 1, c: totalCols - 1 },
  });

  // ── Column widths (auto-fit) ──
  ws["!cols"] = calculateColumnWidths(records);

  // ── Freeze header row ──
  ws["!freeze"] = { xSplit: 0, ySplit: 1 };

  // ── Assemble workbook ──
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Registros");
  return wb;
}

// ── Legacy row builder for CSV (unchanged column layout) ──

function buildCsvExportRows(records: TruckRecord[]) {
  return records.map((r) => {
    return {
      "Fecha y Hora": formatDateHour(r.timestamp),
      Empresa: r.company,
      Transporte: r.transport,
      Patente: r.plate,
      Chofer: r.driver_lastname,
      "Tipo container": r.container_type,
      "Cant.": r.container_qty,
      "Tipo Residuo": r.waste_type,
      "N° Remito": r.remito_no,
      "Ingreso KG": r.weight_in,
      Observaciones: r.observations || "",
    };
  });
}

function buildFileName(prefix?: string): string {
  const now = new Date();
  const dateStr = now
    .toLocaleDateString("es-AR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
    .replace(/\//g, "-");
  return prefix || `TruckLog_Turno_${dateStr}`;
}

async function ensureSharingAvailable(): Promise<string | null> {
  const isAvailable = await Sharing.isAvailableAsync();
  if (!isAvailable) {
    return "La funcionalidad de compartir no está disponible en este dispositivo.";
  }
  return null;
}

// ============================================================
// Generate Excel File — returns file metadata without sharing
// Used by emailService to generate the attachment before sharing
// ============================================================

export interface GeneratedFile {
  uri: string;
  base64: string;
  fileName: string;
}

export async function generateExcelFile(
  records: TruckRecord[],
  fileName?: string
): Promise<GeneratedFile> {
  if (records.length === 0) {
    throw new Error("No hay registros para exportar.");
  }

  const workbook = buildStyledWorkbook(records);
  const wbout = XLSX.write(workbook, { type: "base64", bookType: "xlsx" });

  const finalName = buildFileName(fileName);
  const file = new File(Paths.cache, `${finalName}.xlsx`);

  const binaryString = atob(wbout);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  file.write(bytes);

  return {
    uri: file.uri,
    base64: wbout,
    fileName: `${finalName}.xlsx`,
  };
}

// ============================================================
// Share Excel — generates and opens share dialog
// ============================================================

export async function shareExcelFile(fileUri: string, fileName: string): Promise<void> {
  const sharingError = await ensureSharingAvailable();
  if (sharingError) throw new Error(sharingError);

  await Sharing.shareAsync(fileUri, {
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    dialogTitle: `Compartir reporte: ${fileName}`,
    UTI: "com.microsoft.excel.xlsx",
  });
}

// ============================================================
// Excel (.xlsx) Export — full pipeline (generate + share)
// Kept for manual export from Live Report
// ============================================================

export async function exportRecordsToExcel(
  records: TruckRecord[],
  fileName?: string
): Promise<{ success: boolean; message: string }> {
  try {
    const sharingError = await ensureSharingAvailable();
    if (sharingError) return { success: false, message: sharingError };

    const generated = await generateExcelFile(records, fileName);
    await shareExcelFile(generated.uri, generated.fileName);

    return { success: true, message: `Archivo exportado: ${generated.fileName}` };
  } catch (error: any) {
    console.error("Error exporting to Excel:", error);
    return {
      success: false,
      message: error.message || "Error al exportar el archivo",
    };
  }
}

// ============================================================
// CSV Export
// ============================================================

export async function exportRecordsToCsv(
  records: TruckRecord[],
  fileName?: string
): Promise<{ success: boolean; message: string }> {
  try {
    if (records.length === 0) {
      return { success: false, message: "No hay registros para exportar." };
    }

    const sharingError = await ensureSharingAvailable();
    if (sharingError) return { success: false, message: sharingError };

    const data = buildCsvExportRows(records);

    // Build CSV header + rows
    const headers = Object.keys(data[0]);
    const csvRows = [
      headers.join(","),
      ...data.map((row) =>
        headers
          .map((h) => {
            const val = String((row as any)[h]);
            // Escape values containing commas, quotes, or newlines
            if (val.includes(",") || val.includes('"') || val.includes("\n")) {
              return `"${val.replace(/"/g, '""')}"`;
            }
            return val;
          })
          .join(",")
      ),
    ];
    const csvContent = csvRows.join("\n");

    const finalName = buildFileName(fileName);
    const file = new File(Paths.cache, `${finalName}.csv`);

    // Write as UTF-8 text (with BOM for Excel compatibility)
    const bom = "\uFEFF";
    const encoder = new TextEncoder();
    file.write(encoder.encode(bom + csvContent));

    await Sharing.shareAsync(file.uri, {
      mimeType: "text/csv",
      dialogTitle: "Exportar registros TruckLog",
      UTI: "public.comma-separated-values-text",
    });

    return { success: true, message: `Archivo exportado: ${finalName}.csv` };
  } catch (error: any) {
    console.error("Error exporting to CSV:", error);
    return {
      success: false,
      message: error.message || "Error al exportar el archivo",
    };
  }
}
