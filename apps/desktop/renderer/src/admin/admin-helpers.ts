import {
  AdminApplicationService,
  ApplicationError,
  type AdminOperationsSnapshot,
} from "@lobbycontrol/application";
import type {
  AdminAudit,
  AdminLogEntry,
  AdminReadResult,
  DataImportResult,
} from "@lobbycontrol/contracts";
import type { EditorialMetricItem } from "@lobbycontrol/ui";
import { formatShortDate } from "../shared/status-semantics";
import { extractAuditYmd } from "./audit-utils";

export type SyncHistoryEntry = AdminOperationsSnapshot["syncHistory"]["items"][number];

export interface AuditMonthlyRow {
  readonly id: string;
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly audit: AdminAudit;
  readonly prev: AdminAudit | null;
}

export interface AdminRecordDetailModalState {
  readonly rowKey: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly record: Readonly<Record<string, unknown>>;
}

export type AdminTab =
  "sincronizacion" | "auditoria" | "usuarios" | "database" | "seguridad" | "logs";

export type AdminFilterState = {
  readonly userSearch: string;
  readonly role: string;
  readonly inspectorDatabase: string;
  readonly inspectorTable: string;
  readonly inspectorSearch: string;
  readonly logSeverity: string;
  readonly logSearch: string;
};

export type InspectorRow = Readonly<Record<string, unknown>> & { readonly __rowKey: string };

const MONTH_NAMES_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
] as const;

export const EMPTY_ADMIN_FILTERS: AdminFilterState = {
  userSearch: "",
  role: "",
  inspectorDatabase: "data",
  inspectorTable: "solicitudes_sh",
  inspectorSearch: "",
  logSeverity: "all",
  logSearch: "",
};

export const ROLE_OPTIONS = [
  { value: "Administrador", label: "Administrador" },
  { value: "Auditor", label: "Auditor" },
  { value: "Analista", label: "Analista" },
  { value: "Asistente técnico", label: "Asistente técnico" },
  { value: "Sujeto Pasivo", label: "Sujeto Pasivo" },
];

export const DATABASE_OPTIONS = [
  { value: "data", label: "data.db" },
  { value: "users", label: "users.db" },
  { value: "app", label: "app.db" },
  { value: "local", label: "local.db" },
];

const TABLE_FRIENDLY_NAMES: Readonly<Record<string, string>> = {
  solicitudes_sh: "Solicitudes",
  publicadas_ph: "Audiencias publicadas",
  sujetos_pasivos_sph: "Sujetos pasivos",
  sujetos_pasivos_vigentes: "Sujetos vigentes",
  viajes_vh: "Viajes",
  donativos_dh: "Donativos",
  solicitudes_incorporacion_sisph: "Solicitudes incorporación",
  usuarios: "Usuarios",
  auditoria_semanal: "Control semanal",
  bitacora_asistencias: "Bitácora de asistencias",
  contactos_asistencia: "Contactos de mesa",
  asistencia_categorias: "Categorías de mesa",
  direcciones_municipales: "Direcciones",
  configuracion: "Configuración",
  historial_sincronizaciones: "Historial de sincronización",
  alertas_gestionadas: "Alertas gestionadas",
  configuracion_local: "Configuración local",
  local_database_sync: "Estado de sincronización",
};

export const LOG_SEVERITY_OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "error", label: "Errores" },
  { value: "warn", label: "Advertencias" },
  { value: "auth", label: "Sesión / Auth" },
  { value: "info", label: "Info" },
];

export function formatAuditMonthLabel(occurredAt: string): string {
  const ym = (extractAuditYmd(occurredAt) ?? occurredAt.trim()).slice(0, 7);
  const parts = ym.split("-");
  if (parts.length !== 2) return ym || occurredAt;
  const yearShort = parts[0]?.slice(2) ?? "";
  const monthIdx = Number.parseInt(parts[1] ?? "", 10) - 1;
  const shortName = MONTH_NAMES_SHORT[monthIdx] ?? parts[1] ?? "";
  return `${shortName}-${yearShort}`;
}

export function formatDateTimeLabel(value: string | null | undefined): string {
  if (!value || !value.trim()) return "—";
  const trimmed = value.trim();
  const hasExplicitTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (hasExplicitTimezone) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const dd = String(parsed.getDate()).padStart(2, "0");
      const mm = String(parsed.getMonth() + 1).padStart(2, "0");
      const yyyy = String(parsed.getFullYear());
      const hh = String(parsed.getHours()).padStart(2, "0");
      const min = String(parsed.getMinutes()).padStart(2, "0");
      const ss = String(parsed.getSeconds()).padStart(2, "0");
      return /(?:\s|T)\d{1,2}:\d{2}:\d{2}/.test(trimmed)
        ? `${dd}-${mm}-${yyyy} ${hh}:${min}:${ss}`
        : `${dd}-${mm}-${yyyy} ${hh}:${min}`;
    }
  }
  const datePart = formatShortDate(trimmed);
  const timeMatch = /(?:\s|T)(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(trimmed);
  if (timeMatch) {
    const hh = timeMatch[1]!.padStart(2, "0");
    const mm = timeMatch[2]!;
    const ss = timeMatch[3];
    return ss ? `${datePart} ${hh}:${mm}:${ss}` : `${datePart} ${hh}:${mm}`;
  }
  return datePart;
}

export function formatSyncDirection(direction: string): string {
  const norm = direction.trim().toLowerCase();
  if (norm === "pull") return "Descarga";
  if (norm === "push") return "Publicación";
  return direction;
}

export function formatSyncState(state: string): string {
  const norm = state.trim().toLowerCase();
  if (norm === "confirmed") return "Confirmado";
  if (norm === "published") return "Publicado";
  if (norm === "failed" || norm === "error") return "Con error";
  if (norm === "pending") return "Pendiente";
  return state;
}

export function formatTableOptionLabel(table: string): string {
  const friendly = TABLE_FRIENDLY_NAMES[table];
  return friendly ? `${friendly} (${table})` : table;
}

export function defaultAdminService(): AdminApplicationService {
  return new AdminApplicationService({
    read: window.lobbyControl.admin.read,
    createAudit: window.lobbyControl.admin.createAudit,
    updateAudit: window.lobbyControl.admin.updateAudit,
    deleteAudit: window.lobbyControl.admin.deleteAudit,
    createUser: window.lobbyControl.admin.createUser,
    updateUser: window.lobbyControl.admin.updateUser,
    deleteUser: window.lobbyControl.admin.deleteUser,
    selectOpenFile: window.lobbyControl.desktop.selectOpenFile,
    importData: window.lobbyControl.admin.importData,
    syncStatus: window.lobbyControl.publication.status,
    syncData: () => window.lobbyControl.publication.syncData(crypto.randomUUID()),
    syncUsers: () => window.lobbyControl.publication.syncUsers(crypto.randomUUID()),
    publishData: () => window.lobbyControl.publication.publishData(crypto.randomUUID()),
    publishUsers: () => window.lobbyControl.publication.publishUsers(crypto.randomUUID()),
    syncHistory: window.lobbyControl.publication.history,
    credentialStatus: window.lobbyControl.publisher.credentialStatus,
    importCredential: window.lobbyControl.publisher.importCredential,
    selectBackupTarget: window.lobbyControl.desktop.selectSaveTarget,
    backupDatabase: window.lobbyControl.desktop.backupDatabase,
    searchSubjects: window.lobbyControl.sujetosPasivos.search,
  });
}

export function adminFailure(error: unknown): ApplicationError {
  return error instanceof ApplicationError
    ? error
    : new ApplicationError(
        "ADMIN_READ_UNAVAILABLE",
        "No fue posible cargar la información administrativa.",
        true,
        crypto.randomUUID(),
      );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function logTone(severity: AdminLogEntry["severity"]) {
  if (severity === "error") return "danger" as const;
  if (severity === "warn") return "warning" as const;
  if (severity === "auth") return "info" as const;
  return "neutral" as const;
}

export function logSeverityLabel(severity: AdminLogEntry["severity"]): string {
  if (severity === "error") return "Error";
  if (severity === "warn") return "Advertencia";
  if (severity === "auth") return "Sesión";
  return "Info";
}

export function syncStateTone(state: string) {
  const norm = state.trim().toLowerCase();
  if (norm === "failed" || norm === "error") return "danger" as const;
  if (norm === "pending") return "warning" as const;
  return "success" as const;
}

export function computeMonthlyAuditRows(
  result: AdminReadResult | null,
): ReadonlyArray<AuditMonthlyRow> {
  const source = result?.auditMonthly;
  let sortedDesc: AdminAudit[];
  if (source && source.length > 0) {
    sortedDesc = [...source];
  } else {
    const chronological = [...(result?.audits ?? [])].sort((a, b) =>
      a.occurredAt.localeCompare(b.occurredAt),
    );
    const map = new Map<string, AdminAudit>();
    for (const audit of chronological) {
      const key = (extractAuditYmd(audit.occurredAt) ?? audit.occurredAt.trim()).slice(0, 7);
      if (key.length === 7) map.set(key, audit);
    }
    sortedDesc = [...map.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([, audit]) => audit);
  }
  return sortedDesc.map((audit, index) => {
    const monthKey = (extractAuditYmd(audit.occurredAt) ?? audit.occurredAt.trim()).slice(0, 7);
    return {
      id: monthKey || audit.id,
      monthKey,
      monthLabel: formatAuditMonthLabel(audit.occurredAt),
      audit,
      prev: sortedDesc[index + 1] ?? null,
    };
  });
}

export function buildSyncMetrics(params: {
  readonly operations: AdminOperationsSnapshot | null;
  readonly result: AdminReadResult | null;
  readonly lastImportResult: DataImportResult | null;
  readonly lastImportFileName: string | null;
}): ReadonlyArray<EditorialMetricItem> {
  const { lastImportFileName, lastImportResult, operations, result } = params;
  if (!operations) return [];
  const dataState = operations.syncStatus.states.find((s) => s.kind === "data");
  const usersState = operations.syncStatus.states.find((s) => s.kind === "users");
  const sessionInserted = lastImportResult
    ? lastImportResult.stats.sh.inserts +
      lastImportResult.stats.ph.inserts +
      lastImportResult.stats.sph.inserts +
      lastImportResult.stats.vh.inserts +
      lastImportResult.stats.dh.inserts +
      lastImportResult.stats.sisph.inserts
    : null;
  const sessionUpdated = lastImportResult
    ? lastImportResult.stats.sh.updates +
      lastImportResult.stats.ph.updates +
      lastImportResult.stats.sph.updates +
      lastImportResult.stats.vh.updates +
      lastImportResult.stats.dh.updates +
      lastImportResult.stats.sisph.updates
    : null;
  const persistedImport = result?.lastImport ?? null;
  const hasImport = sessionInserted !== null || persistedImport !== null;
  const effectiveInserted = sessionInserted ?? persistedImport?.insertedCount ?? null;
  const effectiveUpdated = sessionUpdated ?? persistedImport?.updatedCount ?? null;
  const importValue = !hasImport
    ? "Sin importar"
    : effectiveInserted !== null
      ? effectiveInserted > 0
        ? `${effectiveInserted} nuevos`
        : `${effectiveUpdated ?? 0} actualizados`
      : "Importado";
  const importSubtitle = !hasImport
    ? "Selecciona un libro .xlsx"
    : lastImportFileName
      ? lastImportFileName
      : [
          persistedImport?.fileName,
          persistedImport?.occurredAt ? formatDateTimeLabel(persistedImport.occurredAt) : null,
        ]
          .filter(Boolean)
          .join(" · ") || "Libro Excel registrado";
  return [
    {
      id: "spStatus",
      label: "Estado SharePoint",
      value: operations.syncStatus.states.length > 0 ? "Conectado" : "Sin historial",
      subtitle: dataState ? formatDateTimeLabel(dataState.updatedAt) : "Sin sincronizaciones",
      tone: operations.syncStatus.states.length > 0 ? "success" : "neutral",
    },
    {
      id: "dataGen",
      label: "Base Lobby (data.db)",
      value: dataState ? `Gen #${dataState.generation}` : "Sin datos",
      subtitle: dataState ? formatDateTimeLabel(dataState.updatedAt) : "Pendiente",
      tone: "info",
    },
    {
      id: "usersGen",
      label: "Usuarios (users.db)",
      value: usersState ? `Gen #${usersState.generation}` : "Sin datos",
      subtitle: usersState ? formatDateTimeLabel(usersState.updatedAt) : "Pendiente",
      tone: "info",
    },
    {
      id: "xlsxImport",
      label: "Última importación",
      value: importValue,
      subtitle: importSubtitle,
      tone: hasImport ? "success" : "neutral",
    },
  ];
}

export function buildAuditMetrics(
  result: AdminReadResult | null,
): ReadonlyArray<EditorialMetricItem> {
  if (!result) return [];
  return [
    {
      id: "entered",
      label: "Ingresadas (actual)",
      value: result.auditSnapshot.entered,
      subtitle: "En tramitación",
      tone: "info",
    },
    {
      id: "accepted",
      label: "Aceptadas (actual)",
      value: result.auditSnapshot.accepted,
      subtitle: "Agenda habilitada",
      tone: "info",
    },
    {
      id: "published",
      label: "Publicadas (actual)",
      value: result.auditSnapshot.published,
      subtitle: "Audiencias publicadas",
      tone: "success",
    },
    {
      id: "others",
      label: "Otras (actual)",
      value:
        result.auditSnapshot.rejected +
        result.auditSnapshot.suspended +
        result.auditSnapshot.cancelled +
        result.auditSnapshot.delegated,
      subtitle: `${result.auditSnapshot.rejected} rech. · ${result.auditSnapshot.suspended} susp. · ${result.auditSnapshot.cancelled} canc. · ${result.auditSnapshot.delegated} enc.`,
      tone: "neutral",
    },
  ];
}

export function buildUserMetrics(
  result: AdminReadResult | null,
): ReadonlyArray<EditorialMetricItem> {
  if (!result) return [];
  const analysts = result.userSummary.analysts ?? 0;
  const auditors = result.userSummary.auditors ?? 0;
  return [
    {
      id: "uTotal",
      label: "Total Usuarios",
      value: result.userSummary.total,
      subtitle: result.userSummary.total > 200 ? "Tope visible: 200" : "Cuentas en users.db",
      tone: "neutral",
    },
    {
      id: "uAdmins",
      label: "Administradores",
      value: result.userSummary.administrators,
      subtitle: "Control total",
      tone: "info",
    },
    {
      id: "uAnalystsAuditors",
      label: "Analistas / Auditores",
      value: analysts + auditors,
      subtitle: `${analysts} anal. · ${auditors} aud.`,
      tone: "neutral",
    },
    {
      id: "uAssistPass",
      label: "Asistentes / Sujetos",
      value: result.userSummary.technicalAssistants + result.userSummary.sujetosPasivos,
      subtitle: `${result.userSummary.technicalAssistants} asist. · ${result.userSummary.sujetosPasivos} suj.`,
      tone: "success",
    },
  ];
}

export function buildDbMetrics(result: AdminReadResult | null): ReadonlyArray<EditorialMetricItem> {
  return (result?.databaseHealth ?? []).map((health) => {
    const integrityOk = health.integrity === "ok";
    const foreignKeysOk = health.foreignKeys === "ok";
    return {
      id: health.database,
      label: health.fileName,
      value: `${health.tableCount} tablas · v${health.userVersion}`,
      subtitle: `${formatBytes(health.bytes)} · ${integrityOk ? "Integridad OK" : "Integridad alerta"} · ${foreignKeysOk ? "Claves OK" : "Claves alerta"}`,
      tone: integrityOk && foreignKeysOk ? "success" : "danger",
    };
  });
}

export function buildSecurityMetrics(
  operations: AdminOperationsSnapshot | null,
): ReadonlyArray<EditorialMetricItem> {
  if (!operations) return [];
  return [
    {
      id: "credReady",
      label: "Credencial de publicación",
      value: operations.credentialStatus.credentialReady ? "Lista para publicar" : "No cargada",
      subtitle: operations.credentialStatus.credentialBusy
        ? "Operación en curso"
        : operations.credentialStatus.credentialReady
          ? "Firma digital activa"
          : "Requiere importar archivo",
      tone: operations.credentialStatus.credentialReady ? "success" : "warning",
    },
    {
      id: "pubEmail",
      label: "Cuenta SharePoint autorizada",
      value: operations.credentialStatus.publisherEmail ?? "Sin correo",
      subtitle: operations.credentialStatus.credentialReady
        ? "Administrador autorizado"
        : "Pendiente de credencial",
      tone: "info",
    },
    {
      id: "dpapi",
      label: "Protección local de clave",
      value: operations.credentialStatus.encryptionAvailable ? "Activa" : "No disponible",
      subtitle: "Almacén seguro de Windows",
      tone: operations.credentialStatus.encryptionAvailable ? "success" : "danger",
    },
  ];
}

export function buildLogMetrics(
  result: AdminReadResult | null,
): ReadonlyArray<EditorialMetricItem> {
  if (!result) return [];
  const s = result.logs.summary ?? {
    total: result.logs.total,
    error: result.logs.items.filter((item) => item.severity === "error").length,
    warn: result.logs.items.filter((item) => item.severity === "warn").length,
    auth: result.logs.items.filter((item) => item.severity === "auth").length,
    info: result.logs.items.filter((item) => item.severity === "info").length,
  };
  return [
    {
      id: "logTotal",
      label: "Total eventos",
      value: s.total,
      subtitle: "Últimos 500 registros",
      tone: "neutral",
    },
    {
      id: "logError",
      label: "Errores",
      value: s.error,
      subtitle: "Fallos registrados",
      tone: s.error > 0 ? "danger" : "neutral",
    },
    {
      id: "logWarn",
      label: "Advertencias",
      value: s.warn,
      subtitle: "Red y sincronización",
      tone: s.warn > 0 ? "warning" : "neutral",
    },
    {
      id: "logAuth",
      label: "Sesión / Auth",
      value: s.auth,
      subtitle: "Accesos y validaciones",
      tone: "info",
    },
  ];
}
