import {
  ApplicationError,
  HelpdeskApplicationService,
  type HelpdeskGateway,
} from "@lobbycontrol/application";
import type { HelpdeskTicket, PdfDocumentModel } from "@lobbycontrol/contracts";
import type { ChartDatum } from "@lobbycontrol/ui";
import { joinCellLines } from "../shared/export-helpers";
import { formatLocalIsoDate, formatShortDate } from "../shared/status-semantics";
import type { ExcelCell } from "../shared/use-table-export";
import type {
  CategoryFormState,
  ContactFormState,
  DepartmentFormState,
  EntryFormState,
} from "./HelpdeskModals";

/** Pestañas principales del módulo de Mesa de Ayuda. */
export type HelpdeskTab = "bitacora" | "directorio" | "categorias" | "direcciones";

/** Estado unificado de filtros entre las cuatro pestañas de Mesa de Ayuda. */
export type HelpdeskFilterState = {
  readonly ticketSearch: string;
  readonly channel: string;
  readonly category: string;
  readonly department: string;
  readonly status: string;
  readonly dateFrom: string;
  readonly dateTo: string;
  readonly contactSearch: string;
  readonly catalogSearch: string;
};

export const EMPTY_HELPDESK_FILTERS: HelpdeskFilterState = {
  ticketSearch: "",
  channel: "",
  category: "",
  department: "",
  status: "",
  dateFrom: "",
  dateTo: "",
  contactSearch: "",
  catalogSearch: "",
};

export const HELPDESK_CHANNEL_OPTIONS = [
  { value: "correo", label: "Correo" },
  { value: "telefono", label: "Teléfono" },
  { value: "presencial", label: "Presencial" },
  { value: "teams", label: "Teams" },
];

export const HELPDESK_STATUS_OPTIONS = [
  { value: "resuelta", label: "Resuelta" },
  { value: "pendiente", label: "Pendiente" },
  { value: "seguimiento", label: "En seguimiento" },
];

export const emptyEntryForm: EntryFormState = {
  id: null,
  expectedEtag: null,
  occurredAt: "",
  channel: "correo",
  requesterName: "",
  department: "",
  email: "",
  phone: "",
  category: "Incidencias técnicas",
  lobbyFolio: "",
  reason: "",
  solution: "",
  status: "resuelta",
  represented: "",
  contactId: "",
};

export const emptyContactForm: ContactFormState = {
  id: null,
  expectedEtag: null,
  name: "",
  department: "",
  email: "",
  phone: "",
  notes: "",
};

export const emptyCategoryForm: CategoryFormState = {
  id: null,
  expectedEtag: null,
  name: "",
  description: "",
};

export const emptyDepartmentForm: DepartmentFormState = {
  id: null,
  expectedEtag: null,
  acronym: "",
  name: "",
};

/** Instancia el servicio por defecto de Mesa de Ayuda conectado al preload IPC. */
export function defaultHelpdeskService(): HelpdeskApplicationService {
  const gateway: HelpdeskGateway = {
    ...(window.lobbyControl.helpdesk as HelpdeskGateway),
    selectSaveTarget: window.lobbyControl.desktop.selectSaveTarget,
    generateExcel: window.lobbyControl.desktop.generateExcel,
    generatePdf: window.lobbyControl.desktop.generatePdf,
    revealArtifact: window.lobbyControl.desktop.revealArtifact,
    openEmailDraft: window.lobbyControl.desktop.openEmailDraft,
  };
  return new HelpdeskApplicationService(gateway);
}

/** Normaliza errores desconocidos hacia un `ApplicationError` presentable en UI. */
export function helpdeskFailure(error: unknown): ApplicationError {
  return error instanceof ApplicationError
    ? error
    : new ApplicationError(
        "HELPDESK_UNAVAILABLE",
        "No fue posible completar la operación en la mesa de ayuda.",
        true,
        crypto.randomUUID(),
      );
}

/** Agrupa atenciones por dirección y evolución mensual para los gráficos de bitácora. */
export function buildHelpdeskAnalyticsSeries(tickets: readonly HelpdeskTicket[]): {
  readonly byDepartment: ChartDatum[];
  readonly byMonth: ChartDatum[];
} {
  const deptMap = new Map<string, number>();
  const monthMap = new Map<string, number>();
  for (const ticket of tickets) {
    const deptKey = ticket.department || "Sin dir.";
    deptMap.set(deptKey, (deptMap.get(deptKey) ?? 0) + 1);
    const monthKey = (ticket.occurredAt ?? "").slice(0, 7) || "Sin fecha";
    monthMap.set(monthKey, (monthMap.get(monthKey) ?? 0) + 1);
  }
  return {
    byDepartment: [...deptMap.entries()].map(([label, value]) => ({ label, value })),
    byMonth: [...monthMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, value]) => ({ label, value })),
  };
}

/** Proyecta asistencias hacia filas planas exportables en Excel OOXML. */
export function buildTicketExcelRows(
  tickets: readonly HelpdeskTicket[],
): Record<string, ExcelCell>[] {
  return tickets.map((ticket) => ({
    Codigo: ticket.code,
    Fecha: ticket.occurredAt ?? "",
    Canal: ticket.channel,
    Solicitante: ticket.requesterName,
    Direccion: ticket.department ?? "",
    Correo: ticket.email ?? "",
    Categoria: ticket.category,
    Estado: ticket.status,
    Motivo: ticket.reason,
  }));
}

/** Construye el modelo documental PDF para la exportación de bitácora. */
export function buildTicketPdfModel(params: {
  readonly tickets: readonly HelpdeskTicket[];
  readonly totalTickets: number;
  readonly resolvedTickets: number;
  readonly activeSummary: string;
}): PdfDocumentModel {
  return {
    title: "Reporte de Bitácora — Mesa de Ayuda Ley del Lobby",
    subtitle: "Bitácora de asistencias",
    reportCode: null,
    generatedAt: formatLocalIsoDate(),
    summary: [
      { label: "Registros exportados", value: String(params.tickets.length) },
      { label: "Total asistencias", value: String(params.totalTickets) },
      { label: "Resueltas", value: String(params.resolvedTickets) },
      { label: "Filtros activos", value: params.activeSummary },
    ],
    sections: [
      {
        heading: "Asistencias registradas",
        columns: ["Código", "Fecha / Canal", "Solicitante", "Materia / Folio", "Motivo", "Estado"],
        rows: params.tickets.map((ticket) => [
          ticket.code,
          joinCellLines(formatShortDate(ticket.occurredAt), ticket.channel),
          joinCellLines(ticket.requesterName, ticket.department ?? "—"),
          joinCellLines(ticket.category, ticket.lobbyFolio ?? "Sin folio"),
          ticket.reason,
          ticket.status,
        ]),
      },
    ],
    footerNote: null,
  };
}

/** Calcula el arreglo de IDs tras desplazar un elemento una posición en catálogos ordenables. */
export function swapAdjacentIds(
  items: ReadonlyArray<{ readonly id: string }>,
  index: number,
  direction: -1 | 1,
): string[] | null {
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= items.length) return null;
  const ids = items.map((item) => item.id);
  const currentId = ids[index];
  const targetId = ids[targetIndex];
  if (!currentId || !targetId) return null;
  ids[index] = targetId;
  ids[targetIndex] = currentId;
  return ids;
}
