import {
  isEvaluationCommitteePosition,
  type ExcelRowCell,
  type PdfDocumentModel,
  type PdfSection,
  type SolicitudListItem,
} from "@lobbycontrol/contracts";
import { clipPdfText, joinCellLines } from "../shared/export-helpers";
export { clipPdfText };
import {
  formatShortDate,
  formatShortDateTime,
  resolveSolicitudCompliance,
} from "../shared/status-semantics";

const PRIORITY_POSITION_CODES: readonly string[] = ["ALC", "CON", "DOM", "SECMUN", "CE"];
const MAX_PDF_SECTION_ROWS = 2_000;

interface PositionAbbreviationRule {
  readonly abbr: string;
  readonly matches: readonly string[];
  readonly pattern?: RegExp;
}

const POSITION_ABBREVIATION_RULES: ReadonlyArray<PositionAbbreviationRule> = [
  { abbr: "ALC", matches: ["alcalde", "alcaldesa"] },
  { abbr: "DAF", matches: ["administracion y finanzas", "daf"] },
  { abbr: "ADM", matches: [], pattern: /^administrador(?:a)?\b/ },
  { abbr: "DITEC", matches: ["tecnologia y comunicaciones", "ditec"] },
  {
    abbr: "JGAB",
    matches: ["gabinete alcaldia", "asistente alcaldia", "jefe de gabinete", "jefa de gabinete"],
  },
  {
    abbr: "COMS",
    matches: [
      "comunicaciones alcaldia",
      "encargado de comunicaciones",
      "encargada de comunicaciones",
      "comunicaciones",
    ],
  },
  { abbr: "CON", matches: ["concejal", "concejala"] },
  { abbr: "SECPLA", matches: ["comunal de planificacion", "secpla"] },
  { abbr: "SECMUN", matches: [], pattern: /\bsecretari[oa]\b/ },
  { abbr: "COMP", matches: ["compras publicas"] },
  { abbr: "SMAPA", matches: ["smapa"] },
  { abbr: "DISAM", matches: ["de salud", "disam"] },
  { abbr: "INSP", matches: ["inspeccion"] },
  { abbr: "DRDE", matches: ["riesgo, desastres", "riesgo desastres", "drde"] },
  { abbr: "DTT", matches: ["transito", "dtt"] },
  { abbr: "OPS", matches: ["operaciones"] },
  { abbr: "DAOGA", matches: ["aseo, ornato", "aseo ornato", "daoga"] },
  { abbr: "RRHH", matches: ["recursos humanos", "rrhh"] },
  { abbr: "DIPRESEC", matches: ["prevencion y seguridad", "dipresec"] },
  { abbr: "DOM", matches: ["de obras", "(dom)", " dom"] },
  { abbr: "DIDECO", matches: ["desarrollo comunitario", "dideco"] },
  { abbr: "DAJ", matches: ["asesoria juridica", "daj"] },
  { abbr: "CTRL", matches: ["control"] },
  { abbr: "REN", matches: ["rentas"] },
];

/**
 * Contadores agregados por estado y cumplimiento temporal para reportes.
 */
export interface ReportStatusCounts {
  readonly total: number;
  readonly ingresada: number;
  readonly aceptada: number;
  readonly rechazada: number;
  readonly suspendida: number;
  readonly cancelada: number;
  readonly encomendada: number;
  readonly pendingPublication: number;
  readonly inTime: number;
  readonly overdue: number;
}

/**
 * Grupo agregado de solicitudes pertenecientes a un mismo sujeto pasivo.
 */
export interface ConsolidatedSubjectGroup extends ReportStatusCounts {
  /** Identificador normalizado usado como clave de agrupación. */
  readonly key: string;
  readonly name: string;
  readonly position: string;
  /** Sigla abreviada del cargo para ordenamiento y tablas compactas. */
  readonly abbr: string;
  readonly rows: readonly SolicitudListItem[];
}

/**
 * Resultado consolidado del análisis de solicitudes para tablero y exportaciones.
 */
export interface ConsolidatedReportData {
  readonly groups: readonly ConsolidatedSubjectGroup[];
  readonly totals: ReportStatusCounts;
  /** Porcentaje formateado de registros dentro de plazo. */
  readonly compliantPercent: string;
  /** Porcentaje formateado de registros fuera de plazo. */
  readonly overduePercent: string;
}

function createMutableCounts() {
  return {
    total: 0,
    ingresada: 0,
    aceptada: 0,
    rechazada: 0,
    suspendida: 0,
    cancelada: 0,
    encomendada: 0,
    pendingPublication: 0,
    inTime: 0,
    overdue: 0,
  };
}

function normalizePlainLower(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Formatea una fecha en formato ISO local `YYYY-MM-DD`.
 *
 * @param date - Fecha a formatear (por defecto la fecha actual).
 * @returns Cadena ISO en zona horaria local.
 */
export function formatLocalIsoDate(date = new Date()): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Genera una marca compacta `YYYYMMDD` útil para sufijos de archivos exportados.
 *
 * @param date - Fecha base para el sello.
 * @returns Cadena numérica local sin separadores.
 */
export function formatLocalDateStamp(date = new Date()): string {
  return formatLocalIsoDate(date).replace(/-/g, "");
}

/**
 * Convierte el título de un cargo en una sigla corta para encabezados y ordenamiento.
 *
 * @param position - Nombre completo del cargo o función.
 * @returns Sigla normalizada del cargo.
 */
export function abbreviateReportPosition(
  position: string | null | undefined,
  procurementCode?: string | null | undefined,
): string {
  if (isEvaluationCommitteePosition(position, procurementCode)) {
    return "CE";
  }
  const clean = normalizePlainLower(position ?? "");
  if (!clean) return "TODOS";
  for (const rule of POSITION_ABBREVIATION_RULES) {
    if (rule.pattern && rule.pattern.test(clean)) {
      return rule.abbr;
    }
    if (rule.matches.some((pattern) => clean.includes(pattern))) {
      return rule.abbr;
    }
  }
  return "GEN";
}

/**
 * Normaliza un nombre para utilizarlo de forma segura en nombres de archivo.
 *
 * @param name - Nombre original con posibles tildes o caracteres especiales.
 * @returns Texto ASCII sin caracteres reservados del sistema de archivos.
 */
export function sanitizeNameForReportFilename(name: string | null | undefined): string {
  const raw = (name ?? "").trim();
  if (!raw || raw.toLowerCase() === "todos") return "Todos";

  const withoutControlChars = [...raw].filter((ch) => ch.charCodeAt(0) >= 32).join("");
  const asciiWords = withoutControlChars
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[<>:"/\\|?*]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join("");

  const safe = asciiWords || "SinNombre";
  return safe.slice(0, 72);
}

/**
 * Construye el nombre de archivo estándar para el reporte individual RAP en PDF.
 *
 * @param name - Nombre completo del sujeto pasivo.
 * @param date - Fecha de emisión para el sufijo del archivo.
 * @returns Nombre de archivo `.pdf` sanitizado.
 */
export function buildSubjectRapPdfFileName(
  rapCode: string,
  position: string | null | undefined,
  sujetoPasivo: string | null | undefined,
  procurementCode?: string | null | undefined,
): string {
  const abbr = abbreviateReportPosition(position, procurementCode);
  const safeRap = rapCode.replace(/[<>:"/\\|?*\s]/g, "_").trim() || "RAP";
  const safeAbbr = abbr.replace(/[<>:"/\\|?*\s]/g, "_").trim() || "GEN";
  const prefix = `${safeRap}_${safeAbbr}_`;
  const suffix = ".pdf";
  const maxNameLength = Math.max(8, 128 - prefix.length - suffix.length);
  const safeName = sanitizeNameForReportFilename(sujetoPasivo).slice(0, maxNameLength);
  return `${prefix}${safeName}${suffix}`;
}

/**
 * Agrupa solicitudes por sujeto pasivo y calcula totales de estado y cumplimiento.
 *
 * @param rows - Filas crudas de solicitudes a consolidar.
 * @param asOfDate - Fecha de corte para evaluar plazos vencidos y pendientes.
 * @returns Grupos ordenados, totales globales y porcentajes de cumplimiento.
 */
export function groupAndAggregateReportRows(
  rows: readonly SolicitudListItem[],
  isPendingPublication: (row: SolicitudListItem) => boolean,
  todayIso?: string,
): ConsolidatedReportData {
  const bucketMap = new Map<
    string,
    {
      readonly key: string;
      readonly name: string;
      readonly position: string;
      readonly abbr: string;
      readonly counts: ReturnType<typeof createMutableCounts>;
      readonly rows: SolicitudListItem[];
    }
  >();

  const totals = createMutableCounts();

  for (const row of rows) {
    const name = (row.sujetoPasivo ?? "").trim() || "Sin Nombre";
    const position = (row.cleanPosition ?? row.position ?? "").trim() || "Sin Cargo";
    const key = `${name}|||${position}`;
    let entry = bucketMap.get(key);
    if (!entry) {
      entry = {
        key,
        name,
        position,
        abbr: abbreviateReportPosition(position, row.procurementCode),
        counts: createMutableCounts(),
        rows: [],
      };
      bucketMap.set(key, entry);
    }

    entry.rows.push(row);
    entry.counts.total += 1;
    totals.total += 1;

    const pending = isPendingPublication(row);
    const effectiveStatus = pending
      ? "pendiente de publicación"
      : (row.status ?? "Ingresada").trim().toLowerCase();

    if (effectiveStatus === "ingresada") {
      entry.counts.ingresada += 1;
      totals.ingresada += 1;
    } else if (effectiveStatus === "aceptada") {
      entry.counts.aceptada += 1;
      totals.aceptada += 1;
    } else if (effectiveStatus === "rechazada") {
      entry.counts.rechazada += 1;
      totals.rechazada += 1;
    } else if (effectiveStatus === "suspendida") {
      entry.counts.suspendida += 1;
      totals.suspendida += 1;
    } else if (effectiveStatus === "cancelada") {
      entry.counts.cancelada += 1;
      totals.cancelada += 1;
    } else if (effectiveStatus === "encomendada") {
      entry.counts.encomendada += 1;
      totals.encomendada += 1;
    } else if (effectiveStatus === "pendiente de publicación") {
      entry.counts.pendingPublication += 1;
      totals.pendingPublication += 1;
    }

    const plazo = resolveSolicitudCompliance(row, {
      mode: pending ? "por-publicar" : "solicitudes",
      ...(todayIso ? { todayIso } : {}),
    });
    const overdue = plazo.code === "FDP" || plazo.code === "RFP";
    if (overdue) {
      entry.counts.overdue += 1;
      totals.overdue += 1;
    } else {
      entry.counts.inTime += 1;
      totals.inTime += 1;
    }
  }

  const groups: ConsolidatedSubjectGroup[] = [...bucketMap.values()]
    .map((entry) => ({
      key: entry.key,
      name: entry.name,
      position: entry.position,
      abbr: entry.abbr,
      rows: entry.rows,
      ...entry.counts,
    }))
    // Prioriza jerarquías clave definidas y ordena el resto alfabéticamente en español.
    .sort((a, b) => {
      const idxA = PRIORITY_POSITION_CODES.indexOf(a.abbr);
      const idxB = PRIORITY_POSITION_CODES.indexOf(b.abbr);
      const prioA = idxA !== -1 ? idxA : 999;
      const prioB = idxB !== -1 ? idxB : 999;
      if (prioA !== prioB) return prioA - prioB;
      if (a.abbr !== b.abbr) return a.abbr.localeCompare(b.abbr, "es");
      const byName = a.name.localeCompare(b.name, "es");
      if (byName !== 0) return byName;
      return a.position.localeCompare(b.position, "es");
    });

  const compliantPercent =
    totals.total > 0 ? ((totals.inTime / totals.total) * 100).toFixed(1) : "0.0";
  const overduePercent =
    totals.total > 0 ? ((totals.overdue / totals.total) * 100).toFixed(1) : "0.0";

  return {
    groups,
    totals,
    compliantPercent,
    overduePercent,
  };
}

/**
 * Arma el modelo tabular de un documento PDF individual de reporte por sujeto.
 *
 * @param options - Grupo del sujeto, lista de filas, fecha de corte y metadatos de exportación.
 * @returns Modelo estructurado listo para el generador PDF de IPC.
 */
export function buildSubjectRapPdfDocumentModel(options: {
  readonly group: ConsolidatedSubjectGroup;
  readonly rapCode: string;
  readonly activeFiltersSummary: string;
  readonly generatedAt: string;
  readonly isPendingPublication: (row: SolicitudListItem) => boolean;
  readonly todayIso?: string;
}): PdfDocumentModel {
  const { group, rapCode, activeFiltersSummary, generatedAt, isPendingPublication, todayIso } =
    options;

  const formattedRows: string[][] = group.rows.map((row, idx) => {
    const pending = isPendingPublication(row);
    const plazo = resolveSolicitudCompliance(row, {
      mode: pending ? "por-publicar" : "solicitudes",
      ...(todayIso ? { todayIso } : {}),
    });
    const positionText = clipPdfText(row.cleanPosition ?? row.position ?? "—");
    const entryLines = joinCellLines(
      formatShortDate(row.entryDate),
      row.responseDeadline ? `Lím. ${formatShortDate(row.responseDeadline)}` : null,
    );
    const scheduleLines = joinCellLines(
      formatShortDateTime(row.scheduledDate),
      row.publicationDeadline ? `Pub. ${formatShortDate(row.publicationDeadline)}` : null,
    );
    const statusText = pending ? "Pendiente de publicación" : (row.status ?? "—");

    return [
      String(idx + 1),
      clipPdfText(row.folio ?? row.lobbyId ?? "Sin folio"),
      positionText || "—",
      clipPdfText(entryLines || "—"),
      clipPdfText(scheduleLines || "—"),
      clipPdfText(statusText),
      clipPdfText(joinCellLines(plazo.code, plazo.detail)),
    ];
  });

  const sections: PdfSection[] = [];
  const columns = [
    "#",
    "Folio",
    "Cargo",
    "Ingreso / Plazo Resp.",
    "Agenda / Plazo Pub.",
    "Estado",
    "Plazo / Retraso",
  ];
  // Fragmenta tablas extensas en bloques de hasta 2.000 filas para evitar saturar el motor PDF.
  for (let offset = 0; offset < formattedRows.length; offset += MAX_PDF_SECTION_ROWS) {
    const slice = formattedRows.slice(offset, offset + MAX_PDF_SECTION_ROWS);
    const heading =
      formattedRows.length > MAX_PDF_SECTION_ROWS
        ? `Detalle de solicitudes (${offset + 1}–${offset + slice.length})`
        : "Detalle de solicitudes";
    sections.push({
      heading,
      columns,
      rows: slice,
    });
  }

  return {
    title: "Reporte de Solicitudes de Audiencia",
    subtitle: clipPdfText(`${group.name} · ${group.position}`, 2_000),
    reportCode: clipPdfText(rapCode, 64),
    generatedAt,
    summary: [
      { label: "Total Solicitudes", value: String(group.total) },
      { label: "En Plazo", value: String(group.inTime) },
      { label: "Fuera de Plazo", value: String(group.overdue) },
      { label: "Pend. Publicación", value: String(group.pendingPublication) },
      { label: "Ingresadas", value: String(group.ingresada) },
      { label: "Aceptadas", value: String(group.aceptada) },
      { label: "Suspendidas", value: String(group.suspendida) },
      {
        label: "Rech. / Canc. / Enc.",
        value: `${group.rechazada} / ${group.cancelada} / ${group.encomendada}`,
      },
      { label: "Filtros aplicados", value: clipPdfText(activeFiltersSummary, 2_000) },
    ],
    sections,
    footerNote: clipPdfText(
      `Correlativo RAP: ${rapCode} · ${group.total} ${group.total === 1 ? "solicitud" : "solicitudes"}`,
      500,
    ),
  };
}

/**
 * Arma el modelo PDF del resumen consolidado agrupado por sujeto pasivo.
 *
 * @param options - Datos consolidados, texto de filtros activos y autor de la exportación.
 * @returns Modelo de documento PDF consolidado.
 */
export function buildConsolidatedPdfDocumentModel(options: {
  readonly consolidated: ConsolidatedReportData;
  readonly activeFiltersSummary: string;
  readonly generatedAt: string;
}): PdfDocumentModel {
  const { consolidated, activeFiltersSummary, generatedAt } = options;
  const { groups, totals, compliantPercent, overduePercent } = consolidated;

  const groupRows = groups.map((group) => [
    clipPdfText(joinCellLines(group.name, `${group.position} [${group.abbr}]`)),
    String(group.total),
    String(group.ingresada),
    String(group.aceptada),
    String(group.rechazada),
    String(group.suspendida),
    String(group.cancelada),
    String(group.encomendada),
    String(group.pendingPublication),
    String(group.inTime),
    String(group.overdue),
  ]);

  const totalsRow = [
    "TOTALES CONSOLIDADOS",
    String(totals.total),
    String(totals.ingresada),
    String(totals.aceptada),
    String(totals.rechazada),
    String(totals.suspendida),
    String(totals.cancelada),
    String(totals.encomendada),
    String(totals.pendingPublication),
    String(totals.inTime),
    String(totals.overdue),
  ];

  const allRows = [...groupRows, totalsRow];
  const columns = [
    "Sujeto Pasivo",
    "Total",
    "Ing.",
    "Acep.",
    "Rech.",
    "Susp.",
    "Canc.",
    "Enc.",
    "P.Pub.",
    "En Plazo",
    "F. Plazo",
  ];
  const sections: PdfSection[] = [];
  for (let offset = 0; offset < allRows.length; offset += MAX_PDF_SECTION_ROWS) {
    const slice = allRows.slice(offset, offset + MAX_PDF_SECTION_ROWS);
    sections.push({
      heading:
        allRows.length > MAX_PDF_SECTION_ROWS
          ? `Resumen por Sujeto Pasivo y Cargo (${offset + 1}–${offset + slice.length})`
          : "Resumen por Sujeto Pasivo y Cargo",
      columns,
      rows: slice,
    });
  }

  return {
    title: "Consolidado de Solicitudes de Audiencia — Ley del Lobby",
    subtitle: "Resumen consolidado por Sujeto Pasivo y Cargo",
    reportCode: null,
    generatedAt,
    summary: [
      { label: "Total Solicitudes", value: String(totals.total) },
      { label: "En Plazo", value: `${totals.inTime} (${compliantPercent}%)` },
      { label: "Fuera de Plazo", value: `${totals.overdue} (${overduePercent}%)` },
      { label: "Pend. Publicación", value: String(totals.pendingPublication) },
      { label: "Filtros aplicados", value: clipPdfText(activeFiltersSummary, 2_000) },
    ],
    sections,
    footerNote: clipPdfText(
      `Consolidado de ${groups.length} sujetos pasivos / cargos · ${totals.total} solicitudes analizadas`,
      500,
    ),
  };
}

/**
 * Proyecta los grupos consolidados en objetos planos para generar planillas Excel.
 *
 * @param reportData - Totales y grupos previamente agregados por sujeto.
 * @returns Arreglo de filas con claves localizadas para exportación tabular.
 */
export function buildConsolidatedExcelRows(
  consolidated: ConsolidatedReportData,
): ReadonlyArray<Readonly<Record<string, ExcelRowCell>>> {
  const { groups, totals } = consolidated;

  const groupRows: Array<Readonly<Record<string, ExcelRowCell>>> = groups.map((group) => ({
    "Sujeto Pasivo": group.name,
    Cargo: group.position,
    Sigla: group.abbr,
    Total: group.total,
    Ingresada: group.ingresada,
    Aceptada: group.aceptada,
    Rechazada: group.rechazada,
    Suspendida: group.suspendida,
    Cancelada: group.cancelada,
    Encomendada: group.encomendada,
    "Pendiente Pub.": group.pendingPublication,
    "En Plazo": group.inTime,
    "Fuera de Plazo": group.overdue,
  }));

  const totalsRow: Readonly<Record<string, ExcelRowCell>> = {
    "Sujeto Pasivo": "TOTALES CONSOLIDADOS",
    Cargo: "",
    Sigla: "",
    Total: totals.total,
    Ingresada: totals.ingresada,
    Aceptada: totals.aceptada,
    Rechazada: totals.rechazada,
    Suspendida: totals.suspendida,
    Cancelada: totals.cancelada,
    Encomendada: totals.encomendada,
    "Pendiente Pub.": totals.pendingPublication,
    "En Plazo": totals.inTime,
    "Fuera de Plazo": totals.overdue,
  };

  return [...groupRows, totalsRow];
}
