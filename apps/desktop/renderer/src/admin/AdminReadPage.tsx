import {
  AdminApplicationService,
  ApplicationError,
  type AdminOperationsSnapshot,
} from "@lobbycontrol/application";
import {
  inspectorTableAllowlist,
  type AdminAudit,
  type AdminLogEntry,
  type AdminLogSeverityFilter,
  type AdminReadInput,
  type AdminReadResult,
  type AdminUser,
  type AdminUserCreateInput,
  type AdminUserUpdateInput,
  type DataImportResult,
  type InspectorDatabase,
  type InspectorTable,
  type SujetoPasivoSearchOption,
} from "@lobbycontrol/contracts";
import {
  Button,
  ErrorState,
  Input,
  StatusIndicator,
  TableSkeleton,
  UniversalFilterBar,
  UniversalInspectorLayout,
  UniversalMasterDetail,
  UniversalPageLayout,
  UniversalSplitLayout,
  UniversalTableLayout,
  type EditorialColumnDef,
  type EditorialMetricItem,
  type EditorialTabItem,
  type FilterTokenDef,
} from "@lobbycontrol/ui";
import { AccessibleGroupedBarChart } from "@lobbycontrol/ui/chart";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronRight,
  DatabaseBackup,
  FileSpreadsheet,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useSession } from "../session/SessionContext";
import { formatShortDate } from "../shared/status-semantics";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { useQueryFilters } from "../shared/use-query-filters";
import {
  hasAuditIncompleteFields,
  hasAuditSnapshotDiscrepancy,
  isAuditLiveCheckActive,
} from "./audit-utils";
import {
  AdminModals,
  type AdminConfirmModalState,
  type AuditFormState,
  type ExcelImportModalState,
} from "./AdminModals";

type SyncHistoryEntry = AdminOperationsSnapshot["syncHistory"]["items"][number];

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

interface AuditMonthlyRow {
  readonly id: string;
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly audit: AdminAudit;
  readonly prev: AdminAudit | null;
}

function formatAuditMonthLabel(occurredAt: string): string {
  const ym = occurredAt.trim().slice(0, 7);
  const parts = ym.split("-");
  if (parts.length !== 2) return ym || occurredAt;
  const yearShort = parts[0]?.slice(2) ?? "";
  const monthIdx = Number.parseInt(parts[1] ?? "", 10) - 1;
  const shortName = MONTH_NAMES_SHORT[monthIdx] ?? parts[1] ?? "";
  return `${shortName}-${yearShort}`;
}

function renderAuditMetricCell(val: number, prevVal: number | null, bold = false) {
  const formatted = val.toLocaleString("es-CL");
  let variationNode = null;
  if (prevVal !== null && prevVal !== 0) {
    const pct = ((val - prevVal) / prevVal) * 100;
    if (pct === 0) {
      variationNode = <span className="text-xs text-muted-foreground">0,00%</span>;
    } else {
      const sign = pct > 0 ? "+" : "";
      const toneClass = pct > 0 ? "text-success-strong" : "text-danger-strong";
      variationNode = (
        <span className={`text-xs font-medium ${toneClass}`}>
          {sign}
          {pct.toFixed(2).replace(".", ",")}%
        </span>
      );
    }
  }
  return (
    <div className="flex flex-col items-start gap-0.5 leading-tight">
      <span className={bold ? "font-bold text-foreground" : undefined}>{formatted}</span>
      {variationNode}
    </div>
  );
}

interface AdminRecordDetailModalState {
  readonly rowKey: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly record: Readonly<Record<string, unknown>>;
}

type AdminTab = "sincronizacion" | "auditoria" | "usuarios" | "database" | "seguridad" | "logs";

type AdminFilterState = {
  readonly userSearch: string;
  readonly role: string;
  readonly inspectorDatabase: string;
  readonly inspectorTable: string;
  readonly inspectorSearch: string;
  readonly logSeverity: string;
  readonly logSearch: string;
};

const EMPTY_ADMIN_FILTERS: AdminFilterState = {
  userSearch: "",
  role: "",
  inspectorDatabase: "data",
  inspectorTable: "solicitudes_sh",
  inspectorSearch: "",
  logSeverity: "all",
  logSearch: "",
};

const ROLE_OPTIONS = [
  { value: "Administrador", label: "Administrador" },
  { value: "Auditor", label: "Auditor" },
  { value: "Analista", label: "Analista" },
  { value: "Asistente técnico", label: "Asistente técnico" },
  { value: "Sujeto Pasivo", label: "Sujeto Pasivo" },
];

const DATABASE_OPTIONS = [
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

const LOG_SEVERITY_OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "error", label: "Errores" },
  { value: "warn", label: "Advertencias" },
  { value: "auth", label: "Sesión / Auth" },
  { value: "info", label: "Info" },
];

type InspectorRow = Readonly<Record<string, unknown>> & { readonly __rowKey: string };

function formatCurrentLocalDateTime(): string {
  const now = new Date();
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function formatDateTimeLabel(value: string | null | undefined): string {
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

function formatSyncDirection(direction: string): string {
  const norm = direction.trim().toLowerCase();
  if (norm === "pull") return "Descarga";
  if (norm === "push") return "Publicación";
  return direction;
}

function formatSyncState(state: string): string {
  const norm = state.trim().toLowerCase();
  if (norm === "confirmed") return "Confirmado";
  if (norm === "published") return "Publicado";
  if (norm === "failed" || norm === "error") return "Con error";
  if (norm === "pending") return "Pendiente";
  return state;
}

function formatTableOptionLabel(table: string): string {
  const friendly = TABLE_FRIENDLY_NAMES[table];
  return friendly ? `${friendly} (${table})` : table;
}

function defaultService(): AdminApplicationService {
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

function failure(error: unknown): ApplicationError {
  return error instanceof ApplicationError
    ? error
    : new ApplicationError(
        "ADMIN_READ_UNAVAILABLE",
        "No fue posible cargar la información administrativa.",
        true,
        crypto.randomUUID(),
      );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function logTone(severity: AdminLogEntry["severity"]) {
  if (severity === "error") return "danger" as const;
  if (severity === "warn") return "warning" as const;
  if (severity === "auth") return "info" as const;
  return "neutral" as const;
}

function logSeverityLabel(severity: AdminLogEntry["severity"]): string {
  if (severity === "error") return "Error";
  if (severity === "warn") return "Advertencia";
  if (severity === "auth") return "Sesión";
  return "Info";
}

function syncStateTone(state: string) {
  const norm = state.trim().toLowerCase();
  if (norm === "failed" || norm === "error") return "danger" as const;
  if (norm === "pending") return "warning" as const;
  return "success" as const;
}

function CollapsibleAuditSection({
  title,
  countLabel,
  open,
  onToggle,
  ariaLabel,
  children,
}: {
  readonly title: string;
  readonly countLabel: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly ariaLabel: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-label={ariaLabel} className="rounded-lg border border-border bg-surface">
      <h2 className="m-0">
        <button
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          onClick={onToggle}
          type="button"
        >
          <span className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-foreground">
            <ChevronRight
              aria-hidden="true"
              className={`size-3.5 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
            />
            <span>{title}</span>
            <span className="font-normal text-muted-foreground">({countLabel})</span>
          </span>
          <span className="font-mono text-xs text-muted-foreground">
            {open ? "Ocultar" : "Mostrar"}
          </span>
        </button>
      </h2>
      {open ? <div className="border-t border-border p-3 lc-view-enter">{children}</div> : null}
    </section>
  );
}

/**
 * Página principal de administración: sincronización/importación, control semanal, usuarios,
 * inspector de bases SQLite, estado de seguridad y visor de logs.
 *
 * @param props - Propiedades opcionales de configuración del componente.
 * @param props.service - Servicio de aplicación inyectable (por defecto usa los canales IPC de `window.lobbyControl`).
 */
export function AdminReadPage({
  service: suppliedService,
}: {
  readonly service?: AdminApplicationService | undefined;
}) {
  const { retry: refreshSession, session } = useSession();
  const service = useMemo(() => suppliedService ?? defaultService(), [suppliedService]);
  const [tab, setTab] = useState<AdminTab>("sincronizacion");

  const [auditPage, setAuditPage] = useState(1);
  const [monthlySectionOpen, setMonthlySectionOpen] = useState(false);
  const [weeklySectionOpen, setWeeklySectionOpen] = useState(true);
  const [inspectorPage, setInspectorPage] = useState(1);
  const [logPage, setLogPage] = useState(1);
  const [syncHistoryLimit, setSyncHistoryLimit] = useState(20);

  const resetPages = useCallback(() => {
    setAuditPage(1);
    setInspectorPage(1);
    setLogPage(1);
  }, []);

  const { debouncedFilters, filters, patchFilters, setFilter } = useQueryFilters<AdminFilterState>({
    initialFilters: EMPTY_ADMIN_FILTERS,
    debounceKeys: ["userSearch", "inspectorSearch", "logSearch"],
    onFiltersResetPage: resetPages,
  });

  const [result, setResult] = useState<AdminReadResult | null>(null);
  const [operations, setOperations] = useState<AdminOperationsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const showDelayedLoading = useDelayedLoading(loading, 140);
  const [error, setError] = useState<ApplicationError | null>(null);

  const [selectedRecordDetail, setSelectedRecordDetail] =
    useState<AdminRecordDetailModalState | null>(null);
  const [selectedSyncHistory, setSelectedSyncHistory] = useState<SyncHistoryEntry | null>(null);

  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditForm, setAuditForm] = useState<AuditFormState>(() => ({
    id: null,
    expectedEtag: null,
    initialStatus: null,
    initialOccurredAt: null,
    occurredAt: formatCurrentLocalDateTime(),
    entered: null,
    accepted: null,
    rejected: null,
    suspended: null,
    cancelled: null,
    delegated: null,
    published: null,
    status: "En revisión",
  }));
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [userEditingId, setUserEditingId] = useState<string | null>(null);
  const [userForm, setUserForm] = useState<AdminUserCreateInput>({
    email: "",
    firstNames: "",
    lastNames: null,
    role: "Analista",
    rut: null,
    assistedRuts: null,
  });
  const [subjectQuery, setSubjectQuery] = useState("");
  const [subjectMatches, setSubjectMatches] = useState<readonly SujetoPasivoSearchOption[]>([]);

  const [credentialPassword, setCredentialPassword] = useState("");
  const [lastImportResult, setLastImportResult] = useState<DataImportResult | null>(null);
  const [lastImportFileName, setLastImportFileName] = useState<string | null>(null);
  const [excelImportState, setExcelImportState] = useState<ExcelImportModalState>({
    open: false,
    phase: "confirm",
    fileName: null,
    grantId: null,
    progress: 0,
    stageLabel: "",
    result: null,
    errorMessage: null,
  });
  const [confirmDialog, setConfirmDialog] = useState<AdminConfirmModalState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<ApplicationError | null>(null);

  const requestVersion = useRef(0);
  const hasResultRef = useRef(false);
  const latestQueryRef = useRef<AdminReadInput | null>(null);

  const activeDb = (
    ["data", "users", "app", "local"].includes(debouncedFilters.inspectorDatabase)
      ? debouncedFilters.inspectorDatabase
      : "data"
  ) as InspectorDatabase;

  const query = useMemo<AdminReadInput>(
    () => ({
      userSearch: debouncedFilters.userSearch,
      role: debouncedFilters.role as AdminReadInput["role"],
      auditPage,
      auditLimit: 10,
      inspectorDatabase: activeDb,
      inspectorTable: debouncedFilters.inspectorTable as InspectorTable,
      inspectorSearch: debouncedFilters.inspectorSearch,
      inspectorPage,
      inspectorLimit: 10,
      logSeverity: (debouncedFilters.logSeverity || "all") as AdminLogSeverityFilter,
      logSearch: debouncedFilters.logSearch,
      logPage,
      logLimit: 10,
    }),
    [activeDb, auditPage, debouncedFilters, inspectorPage, logPage],
  );
  useEffect(() => {
    latestQueryRef.current = query;
  }, [query]);

  const load = useCallback(
    async (forceSync = false, clearMutationFeedback = forceSync) => {
      // Token incremental para descartar respuestas tardías ante cambios rápidos de filtros o pestañas.
      const version = ++requestVersion.current;
      setLoading(true);
      setError(null);
      try {
        const readInput = forceSync
          ? { ...query, forceSync: true }
          : { ...query, skipRemoteSync: true };
        const [readOutcome, opsOutcome] = await Promise.allSettled([
          service.read(readInput),
          service.readOperations({ limit: syncHistoryLimit, offset: 0 }),
        ]);
        if (requestVersion.current !== version) return;

        if (opsOutcome.status === "fulfilled") {
          setOperations(opsOutcome.value);
        }
        if (readOutcome.status === "fulfilled") {
          hasResultRef.current = true;
          setResult(readOutcome.value);
          if (opsOutcome.status === "rejected") {
            setMutationError(failure(opsOutcome.reason));
          } else if (clearMutationFeedback) {
            setMutationError(null);
            setStatusNotice("Información administrativa sincronizada con SharePoint.");
          }
          return;
        }
        throw readOutcome.reason;
      } catch (caught) {
        if (requestVersion.current === version) {
          if (forceSync && hasResultRef.current) {
            setMutationError(failure(caught));
          } else {
            hasResultRef.current = false;
            setResult(null);
            setError(failure(caught));
          }
        }
      } finally {
        if (requestVersion.current === version) setLoading(false);
      }
    },
    [query, service, syncHistoryLimit],
  );

  useEffect(() => {
    if (session?.role !== "Administrador") return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      requestVersion.current += 1;
    };
  }, [load, session?.role]);

  // Reconciliación silenciosa con SharePoint al entrar a Administración sin bloquear el render inicial.
  useEffect(() => {
    if (session?.role !== "Administrador") return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const initialQuery = latestQueryRef.current ?? query;
      const mountVersion = requestVersion.current;
      void service
        .read(initialQuery)
        .then(async (synced) => {
          if (!active) return;
          if (requestVersion.current === mountVersion) {
            hasResultRef.current = true;
            setError(null);
            setResult(synced);
            return;
          }
          const activeVersion = requestVersion.current;
          const currentQuery = latestQueryRef.current ?? initialQuery;
          const refreshed = await service.read({ ...currentQuery, skipRemoteSync: true });
          if (active && requestVersion.current === activeVersion) {
            hasResultRef.current = true;
            setError(null);
            setResult(refreshed);
          }
        })
        .catch(() => undefined);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service, session?.role]);

  useEffect(() => {
    if (!userModalOpen || subjectQuery.trim().length < 2) {
      setSubjectMatches([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void service
        .searchSubjects({ q: subjectQuery.trim(), limit: 20 })
        .then((res) => {
          if (!cancelled) setSubjectMatches(res.items);
        })
        .catch(() => {
          if (!cancelled) setSubjectMatches([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [service, subjectQuery, userModalOpen]);

  const handleTabChange = (nextTab: AdminTab) => {
    setTab(nextTab);
    setSelectedRecordDetail(null);
    setSelectedSyncHistory(null);
    setStatusNotice(null);
    setMutationError(null);
  };

  const tabs = useMemo<ReadonlyArray<EditorialTabItem<AdminTab>>>(
    () => [
      { id: "sincronizacion", label: "Sincronización e Importación" },
      { id: "auditoria", label: "Control Semanal", count: result?.auditTotal },
      { id: "usuarios", label: "Usuarios", count: result?.userSummary.total },
      { id: "database", label: "Base de Datos" },
      { id: "seguridad", label: "Seguridad" },
      { id: "logs", label: "Logs", count: result?.logs.summary?.total ?? result?.logs.total },
    ],
    [result],
  );

  const availableTables = useMemo(() => {
    const db = (filters.inspectorDatabase || "data") as InspectorDatabase;
    const dynamic = result?.inspector.availableTables[db];
    return dynamic?.length ? dynamic : inspectorTableAllowlist[db];
  }, [filters.inspectorDatabase, result?.inspector.availableTables]);

  const clearFeedback = () => {
    setStatusNotice(null);
    setMutationError(null);
  };

  const clearUserFilters = () => {
    patchFilters({ userSearch: "", role: "" });
  };

  const clearDatabaseFilters = () => {
    patchFilters({
      inspectorDatabase: "data",
      inspectorTable: "solicitudes_sh",
      inspectorSearch: "",
    });
    setInspectorPage(1);
    setSelectedRecordDetail(null);
  };

  const clearLogFilters = () => {
    patchFilters({ logSeverity: "all", logSearch: "" });
    setLogPage(1);
    setSelectedRecordDetail(null);
  };

  const handleSubmitAudit = async (event: FormEvent) => {
    event.preventDefault();
    const nextStatus = auditForm.status.trim();
    if (hasAuditIncompleteFields(auditForm)) {
      setMutationError(
        new ApplicationError(
          "AUDIT_FIELDS_REQUIRED",
          "Completa todos los contadores del control semanal antes de guardar.",
          false,
          crypto.randomUUID(),
        ),
      );
      return;
    }
    if (
      nextStatus === "Cerrado" &&
      isAuditLiveCheckActive(auditForm) &&
      hasAuditSnapshotDiscrepancy(auditForm, result?.auditSnapshot)
    ) {
      setMutationError(
        new ApplicationError(
          "AUDIT_DISCREPANCY_CLOSE_BLOCKED",
          "No puedes guardar el control semanal como Cerrado mientras existan discrepancias respecto al sistema. Guárdalo como En revisión o Abierto.",
          false,
          crypto.randomUUID(),
        ),
      );
      return;
    }
    setSubmitting(true);
    clearFeedback();
    try {
      const toInt = (value: number | null) => Math.max(0, Math.trunc(value ?? 0));
      const payload = {
        occurredAt: auditForm.occurredAt.trim(),
        entered: toInt(auditForm.entered),
        accepted: toInt(auditForm.accepted),
        rejected: toInt(auditForm.rejected),
        suspended: toInt(auditForm.suspended),
        cancelled: toInt(auditForm.cancelled),
        delegated: toInt(auditForm.delegated),
        published: toInt(auditForm.published),
        status: nextStatus,
      };
      if (auditForm.id && auditForm.expectedEtag) {
        await service.updateAudit({
          ...payload,
          id: auditForm.id,
          expectedEtag: auditForm.expectedEtag,
        });
        setStatusNotice("Control semanal actualizado correctamente.");
      } else {
        await service.createAudit(payload);
        setStatusNotice("Control semanal registrado correctamente.");
      }
      setAuditModalOpen(false);
      await load();
    } catch (caught) {
      const nextError = failure(caught);
      setMutationError(nextError);
      // Ante conflicto optimista cierra el formulario obsoleto y recarga la versión vigente desde remoto.
      if (nextError.code === "PUBLICATION_CONFLICT") {
        setAuditModalOpen(false);
        await load(true, false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteAudit = useCallback(
    (audit: AdminAudit) => {
      setConfirmDialog({
        open: true,
        title: "Eliminar control semanal",
        description: `¿Eliminar el control semanal del ${formatShortDate(audit.occurredAt)}?`,
        confirmLabel: "Eliminar",
        destructive: true,
        onConfirm: () => {
          setConfirmDialog(null);
          void (async () => {
            setSubmitting(true);
            clearFeedback();
            try {
              await service.deleteAudit({ id: audit.id, expectedEtag: audit.etag });
              setStatusNotice("Control semanal eliminado.");
              await load();
            } catch (caught) {
              const nextError = failure(caught);
              setMutationError(nextError);
              if (nextError.code === "PUBLICATION_CONFLICT") {
                await load(true, false);
              }
            } finally {
              setSubmitting(false);
            }
          })();
        },
      });
    },
    [load, service],
  );

  const handleSubmitUser = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    clearFeedback();
    try {
      const payload: AdminUserCreateInput = {
        ...userForm,
        email: userForm.email.trim().toLowerCase(),
        firstNames: userForm.firstNames.trim(),
        lastNames: userForm.lastNames?.trim() || null,
        rut: userForm.rut?.trim() || null,
        assistedRuts: userForm.assistedRuts?.trim() || null,
      };
      const saved = userEditingId
        ? await service.updateUser({
            ...payload,
            id: userEditingId,
          } satisfies AdminUserUpdateInput)
        : await service.createUser(payload);
      setUserModalOpen(false);
      setStatusNotice(userEditingId ? "Usuario actualizado." : "Usuario creado.");
      if (saved.requiresLogin) {
        window.location.reload();
        return;
      }
      await load();
    } catch (caught) {
      setMutationError(failure(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUser = useCallback(
    (user: AdminUser) => {
      setConfirmDialog({
        open: true,
        title: "Eliminar usuario",
        description: `¿Eliminar el usuario ${user.email}?`,
        confirmLabel: "Eliminar",
        destructive: true,
        onConfirm: () => {
          setConfirmDialog(null);
          void (async () => {
            setSubmitting(true);
            clearFeedback();
            try {
              await service.deleteUser({ id: user.id });
              setStatusNotice("Usuario eliminado.");
              await load();
            } catch (caught) {
              setMutationError(failure(caught));
            } finally {
              setSubmitting(false);
            }
          })();
        },
      });
    },
    [load, service],
  );

  const handleSyncUsers = () => {
    if (session?.role !== "Administrador" || submitting) return;
    setConfirmDialog({
      open: true,
      title: "Actualizar users.db",
      description:
        "¿Descargar el snapshot firmado de users.db desde SharePoint y actualizar la copia local?",
      confirmLabel: "Actualizar users.db",
      onConfirm: () => {
        setConfirmDialog(null);
        void (async () => {
          setSubmitting(true);
          clearFeedback();
          try {
            await service.syncUsers();
            setStatusNotice("Base de usuarios actualizada desde SharePoint.");
            await load();
          } catch (caught) {
            setMutationError(failure(caught));
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const handleSyncData = () => {
    if (session?.role !== "Administrador" || submitting) return;
    setConfirmDialog({
      open: true,
      title: "Actualizar data.db",
      description:
        "¿Descargar el snapshot firmado de data.db desde SharePoint y actualizar la copia local?",
      confirmLabel: "Actualizar data.db",
      onConfirm: () => {
        setConfirmDialog(null);
        void (async () => {
          setSubmitting(true);
          clearFeedback();
          try {
            await service.syncData();
            setStatusNotice("Base de Lobby actualizada desde SharePoint.");
            await load();
          } catch (caught) {
            setMutationError(failure(caught));
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const handlePublishSnapshot = (kind: "data" | "users") => {
    if (session?.role !== "Administrador" || submitting) return;
    const label = kind === "data" ? "data.db (datos de Lobby)" : "users.db (usuarios)";
    setConfirmDialog({
      open: true,
      title: kind === "data" ? "Publicar data.db" : "Publicar users.db",
      description: `¿Publicar una nueva generación firmada de ${label} hacia SharePoint?`,
      confirmLabel: kind === "data" ? "Publicar data.db" : "Publicar users.db",
      onConfirm: () => {
        setConfirmDialog(null);
        void (async () => {
          setSubmitting(true);
          clearFeedback();
          try {
            const receipt =
              kind === "data" ? await service.publishData() : await service.publishUsers();
            setStatusNotice(
              `Snapshot ${kind}.db publicado en SharePoint (Gen #${receipt.generation}).`,
            );
            await load();
          } catch (caught) {
            setMutationError(failure(caught));
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const handleOpenExcelImport = () => {
    clearFeedback();
    setExcelImportState({
      open: true,
      phase: "confirm",
      fileName: null,
      grantId: null,
      progress: 0,
      stageLabel: "",
      result: null,
      errorMessage: null,
    });
  };

  const handleSelectExcelImportFile = async () => {
    clearFeedback();
    try {
      const selection = await service.selectOpenFile({ purpose: "excel-import" });
      if (selection.cancelled || !selection.grantId) return;
      setExcelImportState((prev) => ({
        ...prev,
        phase: "confirm",
        fileName: selection.fileName ?? "libro.xlsx",
        grantId: selection.grantId ?? null,
        errorMessage: null,
      }));
    } catch (caught) {
      setExcelImportState((prev) => ({
        ...prev,
        phase: "error",
        errorMessage: failure(caught).message,
      }));
    }
  };

  const handleConfirmExcelImport = async () => {
    const grantId = excelImportState.grantId;
    if (!grantId) return;
    const fileLabel = excelImportState.fileName ?? "libro.xlsx";
    setSubmitting(true);
    clearFeedback();
    setExcelImportState((prev) => ({
      ...prev,
      phase: "running",
      progress: 20,
      stageLabel: "Validando estructura y hojas del libro...",
      errorMessage: null,
    }));

    const progressTimer = window.setInterval(() => {
      setExcelImportState((prev) => {
        if (prev.phase !== "running") return prev;
        const nextProgress = Math.min(82, prev.progress + 12);
        const nextStage =
          nextProgress >= 55
            ? "Instalando nueva generación en data.db..."
            : "Procesando registros del libro Excel...";
        return { ...prev, progress: nextProgress, stageLabel: nextStage };
      });
    }, 350);

    try {
      const imported = await service.importData({ grantId });
      window.clearInterval(progressTimer);
      setExcelImportState((prev) => ({
        ...prev,
        progress: 92,
        stageLabel: "Actualizando vistas y métricas...",
      }));
      setLastImportResult(imported);
      setLastImportFileName(fileLabel);
      setStatusNotice(
        `Importación completada: ${fileLabel} (${imported.stats.sh.inserts} Solicitudes, ${imported.stats.ph.inserts} Publicadas, ${imported.stats.sph.inserts} Sujetos Pasivos, ${imported.stats.vh.inserts} Viajes, ${imported.stats.dh.inserts} Donativos, ${imported.stats.sisph.inserts} Incorporaciones).`,
      );
      await load();
      setExcelImportState((prev) => ({
        ...prev,
        phase: "done",
        progress: 100,
        stageLabel: "Importación completada.",
        grantId: null,
        result: imported,
      }));
    } catch (caught) {
      window.clearInterval(progressTimer);
      setExcelImportState((prev) => ({
        ...prev,
        phase: "error",
        grantId: null,
        errorMessage: failure(caught).message,
      }));
    } finally {
      window.clearInterval(progressTimer);
      setSubmitting(false);
    }
  };

  const handleImportCredential = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    clearFeedback();
    const password = credentialPassword;
    setCredentialPassword("");
    try {
      const imported = await service.importCredential({ password });
      if (imported.cancelled) return;
      setStatusNotice("Credencial de publicación importada correctamente.");
      await refreshSession();
      await load();
    } catch (caught) {
      setMutationError(failure(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackupDatabase = async (database: InspectorDatabase, fileName: string) => {
    setSubmitting(true);
    clearFeedback();
    try {
      const selection = await service.selectBackupTarget({
        purpose: "database-backup",
        defaultName: `respaldo-${fileName}`,
      });
      if (selection.cancelled || !selection.grantId) return;
      await service.backupDatabase({ grantId: selection.grantId, database });
      setStatusNotice(`Respaldo creado: ${selection.fileName ?? fileName}`);
    } catch (caught) {
      setMutationError(failure(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const canPublish = Boolean(session?.canPublish);

  const userColumns = useMemo<ReadonlyArray<EditorialColumnDef<AdminUser>>>(
    () => [
      {
        id: "name",
        header: "Nombre / Correo",
        renderCell: (row) => (
          <div>
            <div className="font-medium text-foreground">{row.name}</div>
            <div className="font-mono text-muted-foreground">{row.email}</div>
          </div>
        ),
      },
      {
        id: "role",
        header: "Rol",
        renderCell: (row) => <StatusIndicator label={row.role} tone="info" />,
      },
      {
        id: "rut",
        header: "Representación / Asistidos",
        mono: true,
        renderCell: (row) => (
          <span>{row.assistedRuts ? `Asiste: ${row.assistedRuts}` : (row.rut ?? "Global")}</span>
        ),
      },
      {
        id: "actions",
        header: "Acciones",
        align: "right",
        renderCell: (row) => (
          <div className="inline-flex items-center gap-1.5">
            <button
              aria-label={`Editar usuario ${row.email}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
              disabled={!canPublish || submitting}
              onClick={() => {
                clearFeedback();
                setUserEditingId(row.id);
                setSubjectQuery(row.rut ?? "");
                setSubjectMatches([]);
                setUserForm({
                  email: row.email,
                  firstNames: row.firstNames ?? "",
                  lastNames: row.lastNames,
                  role: row.role,
                  rut: row.rut,
                  assistedRuts: row.assistedRuts,
                });
                setUserModalOpen(true);
              }}
              title={
                canPublish
                  ? "Editar usuario"
                  : "Requiere credencial de publicación activa en Seguridad"
              }
              type="button"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
            </button>
            <button
              aria-label={`Eliminar usuario ${row.email}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-danger disabled:opacity-40"
              disabled={!canPublish || submitting}
              onClick={() => void handleDeleteUser(row)}
              title={
                canPublish
                  ? "Eliminar usuario"
                  : "Requiere credencial de publicación activa en Seguridad"
              }
              type="button"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ),
      },
    ],
    [canPublish, handleDeleteUser, submitting],
  );

  const monthlyAuditRows = useMemo<ReadonlyArray<AuditMonthlyRow>>(() => {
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
        const key = audit.occurredAt.trim().slice(0, 7);
        if (key.length === 7) map.set(key, audit);
      }
      sortedDesc = [...map.entries()]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([, audit]) => audit);
    }
    return sortedDesc.map((audit, index) => {
      const monthKey = audit.occurredAt.trim().slice(0, 7);
      return {
        id: monthKey || audit.id,
        monthKey,
        monthLabel: formatAuditMonthLabel(audit.occurredAt),
        audit,
        prev: sortedDesc[index + 1] ?? null,
      };
    });
  }, [result?.auditMonthly, result?.audits]);

  const monthlyVolumeChartData = useMemo(
    () =>
      [...monthlyAuditRows].reverse().map((row) => ({
        month: row.monthLabel,
        total: row.audit.total,
        accepted: row.audit.accepted,
        published: row.audit.published,
      })),
    [monthlyAuditRows],
  );

  const monthlyBreakdownChartData = useMemo(
    () =>
      [...monthlyAuditRows].reverse().map((row) => ({
        month: row.monthLabel,
        rejected: row.audit.rejected,
        delegated: row.audit.delegated,
        cancelled: row.audit.cancelled,
        entered: row.audit.entered,
      })),
    [monthlyAuditRows],
  );

  const monthlyAuditColumns = useMemo<ReadonlyArray<EditorialColumnDef<AuditMonthlyRow>>>(
    () => [
      {
        id: "month",
        header: "Mes",
        mono: true,
        renderCell: (row) => <span className="font-bold uppercase">{row.monthLabel}</span>,
      },
      {
        id: "total",
        header: "Total",
        mono: true,
        renderCell: (row) =>
          renderAuditMetricCell(row.audit.total, row.prev ? row.prev.total : null, true),
      },
      {
        id: "entered",
        header: "Ingresada",
        mono: true,
        renderCell: (row) =>
          renderAuditMetricCell(row.audit.entered, row.prev ? row.prev.entered : null),
      },
      {
        id: "accepted",
        header: "Aceptada",
        mono: true,
        renderCell: (row) =>
          renderAuditMetricCell(row.audit.accepted, row.prev ? row.prev.accepted : null),
      },
      {
        id: "rejected",
        header: "Rechazada",
        mono: true,
        renderCell: (row) =>
          renderAuditMetricCell(row.audit.rejected, row.prev ? row.prev.rejected : null),
      },
      {
        id: "suspended",
        header: "Suspendida",
        mono: true,
        renderCell: (row) =>
          renderAuditMetricCell(row.audit.suspended, row.prev ? row.prev.suspended : null),
      },
      {
        id: "cancelled",
        header: "Cancelada",
        mono: true,
        renderCell: (row) =>
          renderAuditMetricCell(row.audit.cancelled, row.prev ? row.prev.cancelled : null),
      },
      {
        id: "delegated",
        header: "Encomendada",
        mono: true,
        renderCell: (row) =>
          renderAuditMetricCell(row.audit.delegated, row.prev ? row.prev.delegated : null),
      },
      {
        id: "published",
        header: "Publicada",
        mono: true,
        renderCell: (row) =>
          renderAuditMetricCell(row.audit.published, row.prev ? row.prev.published : null),
      },
    ],
    [],
  );

  const auditColumns = useMemo<ReadonlyArray<EditorialColumnDef<AdminAudit>>>(
    () => [
      {
        id: "occurredAt",
        header: "Fecha",
        mono: true,
        renderCell: (row) => <span>{formatDateTimeLabel(row.occurredAt)}</span>,
      },
      {
        id: "total",
        header: "Total",
        mono: true,
        renderCell: (row) => <span className="font-bold">{row.total}</span>,
      },
      {
        id: "primaryBreakdown",
        header: "Ing / Acep / Rech",
        mono: true,
        renderCell: (row) => (
          <span>
            {row.entered} / {row.accepted} / {row.rejected}
          </span>
        ),
      },
      {
        id: "otherBreakdown",
        header: "Susp / Canc / Enc",
        mono: true,
        renderCell: (row) => (
          <span>
            {row.suspended} / {row.cancelled} / {row.delegated}
          </span>
        ),
      },
      {
        id: "published",
        header: "Pub.",
        mono: true,
        renderCell: (row) => <span>{row.published}</span>,
      },
      {
        id: "user",
        header: "Operador",
        renderCell: (row) => <span>{row.user ?? "—"}</span>,
      },
      {
        id: "status",
        header: "Estado",
        renderCell: (row) => {
          const statusTone =
            row.status === "Cerrado"
              ? "success"
              : row.status === "En revisión"
                ? "warning"
                : "info";
          const isLatestOpenWithDiff =
            auditPage === 1 &&
            result?.audits[0]?.id === row.id &&
            row.status !== "Cerrado" &&
            isAuditLiveCheckActive({
              id: row.id,
              initialStatus: row.status,
              occurredAt: row.occurredAt,
              initialOccurredAt: row.occurredAt,
            }) &&
            hasAuditSnapshotDiscrepancy(row, result.auditSnapshot);
          return (
            <div className="inline-flex flex-wrap items-center gap-1.5">
              <StatusIndicator label={row.status} tone={statusTone} />
              {isLatestOpenWithDiff ? <StatusIndicator label="Discrepancia" tone="danger" /> : null}
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "Acciones",
        align: "right",
        renderCell: (row) => (
          <div className="inline-flex items-center gap-1.5">
            <button
              aria-label={`Editar control semanal ${row.id}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => {
                clearFeedback();
                setAuditForm({
                  id: row.id,
                  expectedEtag: row.etag,
                  initialStatus: row.status,
                  initialOccurredAt: row.occurredAt,
                  occurredAt: row.occurredAt,
                  entered: row.entered,
                  accepted: row.accepted,
                  rejected: row.rejected,
                  suspended: row.suspended,
                  cancelled: row.cancelled,
                  delegated: row.delegated,
                  published: row.published,
                  status: row.status,
                });
                setAuditModalOpen(true);
              }}
              type="button"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
            </button>
            <button
              aria-label={`Eliminar control semanal ${row.id}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-danger"
              onClick={() => void handleDeleteAudit(row)}
              type="button"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ),
      },
    ],
    [auditPage, handleDeleteAudit, result],
  );

  const syncColumns = useMemo<ReadonlyArray<EditorialColumnDef<SyncHistoryEntry>>>(
    () => [
      {
        id: "createdAt",
        header: "Fecha y hora",
        mono: true,
        widthClass: "w-40",
        renderCell: (row) => (
          <button
            className="text-left font-mono font-semibold text-primary hover:underline focus-visible:underline focus-visible:outline-none"
            onClick={(event) => {
              event.stopPropagation();
              setSelectedSyncHistory(row);
            }}
            type="button"
          >
            {formatDateTimeLabel(row.createdAt)}
          </button>
        ),
      },
      {
        id: "kind",
        header: "Base",
        mono: true,
        widthClass: "w-24",
        renderCell: (row) => <span className="font-bold">{row.kind}.db</span>,
      },
      {
        id: "direction",
        header: "Operación",
        renderCell: (row) => (
          <span className="block truncate">{formatSyncDirection(row.direction)}</span>
        ),
      },
      {
        id: "generation",
        header: "Generación",
        mono: true,
        widthClass: "w-28",
        renderCell: (row) => <span>Gen #{row.generation}</span>,
      },
      {
        id: "state",
        header: "Estado",
        widthClass: "w-28",
        renderCell: (row) => (
          <StatusIndicator label={formatSyncState(row.state)} tone={syncStateTone(row.state)} />
        ),
      },
    ],
    [],
  );

  const inspectorRows = useMemo<readonly InspectorRow[]>(
    () =>
      (result?.inspector.rows ?? []).map((row, idx) => ({
        ...row,
        __rowKey: `${inspectorPage}-${idx}`,
      })),
    [inspectorPage, result?.inspector.rows],
  );

  const openInspectorRow = useCallback(
    (row: InspectorRow) => {
      setSelectedRecordDetail({
        rowKey: row.__rowKey,
        title: `Registro en ${filters.inspectorTable}`,
        subtitle: `Base ${activeDb}.db`,
        record: row,
      });
    },
    [activeDb, filters.inspectorTable],
  );

  const inspectorColumns = useMemo<ReadonlyArray<EditorialColumnDef<InspectorRow>>>(
    () =>
      (result?.inspector.columns ?? []).slice(0, 5).map((col, idx) => ({
        id: col,
        header: col,
        mono: true,
        renderCell: (row: InspectorRow) =>
          idx === 0 ? (
            <button
              className="block max-w-44 truncate text-left font-mono font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              onClick={(event) => {
                event.stopPropagation();
                openInspectorRow(row);
              }}
              type="button"
            >
              {String(row[col] ?? "—")}
            </button>
          ) : (
            <span className="block max-w-44 truncate">{String(row[col] ?? "—")}</span>
          ),
      })),
    [openInspectorRow, result?.inspector.columns],
  );

  const openLogEntry = useCallback((row: AdminLogEntry) => {
    setSelectedRecordDetail({
      rowKey: row.id,
      title: `Evento ${row.code}`,
      subtitle: formatDateTimeLabel(row.occurredAt),
      record: {
        Nivel: logSeverityLabel(row.severity),
        Código: row.code,
        Fecha: formatDateTimeLabel(row.occurredAt),
        Mensaje: row.message,
        Detalle: row.details ?? "Sin detalles adicionales",
      },
    });
  }, []);

  const logColumns = useMemo<ReadonlyArray<EditorialColumnDef<AdminLogEntry>>>(
    () => [
      {
        id: "occurredAt",
        header: "Fecha y hora",
        mono: true,
        widthClass: "w-40",
        renderCell: (row) => (
          <button
            className="text-left font-mono font-semibold text-primary hover:underline focus-visible:underline focus-visible:outline-none"
            onClick={(event) => {
              event.stopPropagation();
              openLogEntry(row);
            }}
            type="button"
          >
            {formatDateTimeLabel(row.occurredAt)}
          </button>
        ),
      },
      {
        id: "severity",
        header: "Nivel",
        widthClass: "w-28",
        renderCell: (row) => (
          <StatusIndicator label={logSeverityLabel(row.severity)} tone={logTone(row.severity)} />
        ),
      },
      {
        id: "code",
        header: "Código",
        mono: true,
        widthClass: "w-36",
        renderCell: (row) => <span className="block truncate font-mono font-bold">{row.code}</span>,
      },
      {
        id: "message",
        header: "Mensaje",
        renderCell: (row) => <div className="truncate">{row.message}</div>,
      },
    ],
    [openLogEntry],
  );

  const syncInspectorNav = useInspectorNavigation(
    operations?.syncHistory.items ?? [],
    selectedSyncHistory,
    setSelectedSyncHistory,
    useCallback((item: SyncHistoryEntry) => item.id, []),
  );

  const selectedDbRow = useMemo(
    () =>
      tab === "database" && selectedRecordDetail
        ? (inspectorRows.find((r) => r.__rowKey === selectedRecordDetail.rowKey) ?? null)
        : null,
    [inspectorRows, selectedRecordDetail, tab],
  );
  const dbInspectorNav = useInspectorNavigation(
    inspectorRows,
    selectedDbRow,
    openInspectorRow,
    useCallback((item: InspectorRow) => item.__rowKey, []),
  );

  const selectedLogRow = useMemo(
    () =>
      tab === "logs" && selectedRecordDetail
        ? ((result?.logs.items ?? []).find((r) => r.id === selectedRecordDetail.rowKey) ?? null)
        : null,
    [result?.logs.items, selectedRecordDetail, tab],
  );
  const logInspectorNav = useInspectorNavigation(
    result?.logs.items ?? [],
    selectedLogRow,
    openLogEntry,
    useCallback((item: AdminLogEntry) => item.id, []),
  );

  if (session?.role !== "Administrador" || session.representation) {
    return (
      <UniversalPageLayout title="Administración del Sistema">
        <div className="pt-4">
          <ErrorState
            description="Se requiere rol de Administrador para consultar este módulo."
            title="Acceso restringido"
          />
        </div>
      </UniversalPageLayout>
    );
  }

  const syncMetrics: ReadonlyArray<EditorialMetricItem> = operations
    ? (() => {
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
                persistedImport?.occurredAt
                  ? formatDateTimeLabel(persistedImport.occurredAt)
                  : null,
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
      })()
    : [];

  const liveAuditTotal = result
    ? result.auditSnapshot.entered +
      result.auditSnapshot.accepted +
      result.auditSnapshot.rejected +
      result.auditSnapshot.suspended +
      result.auditSnapshot.cancelled +
      result.auditSnapshot.delegated
    : 0;
  const latestSavedAudit = result?.audits[0] ?? null;
  const auditTotalDelta = latestSavedAudit ? liveAuditTotal - latestSavedAudit.total : null;

  const auditMetrics: ReadonlyArray<EditorialMetricItem> = result
    ? [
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
      ]
    : [];

  const userMetrics: ReadonlyArray<EditorialMetricItem> = result
    ? (() => {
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
      })()
    : [];

  const dbMetrics: ReadonlyArray<EditorialMetricItem> = (result?.databaseHealth ?? []).map(
    (health) => ({
      id: health.database,
      label: health.fileName,
      value: `${health.tableCount} tablas · v${health.userVersion}`,
      subtitle: `${formatBytes(health.bytes)} · Integridad OK · Claves OK`,
      tone: health.integrity === "ok" ? "success" : "danger",
    }),
  );

  const securityMetrics: ReadonlyArray<EditorialMetricItem> = operations
    ? [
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
      ]
    : [];

  const logMetrics: ReadonlyArray<EditorialMetricItem> = result
    ? (() => {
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
      })()
    : [];

  const userTokens: ReadonlyArray<FilterTokenDef> = [
    {
      id: "role",
      label: "Rol",
      kind: "select",
      value: filters.role,
      options: ROLE_OPTIONS,
      onChange: (next) => setFilter("role", next),
      onClear: () => setFilter("role", ""),
    },
  ];

  const dbTokens: ReadonlyArray<FilterTokenDef> = [
    {
      id: "db",
      label: "Base de datos",
      kind: "select",
      value: filters.inspectorDatabase,
      options: DATABASE_OPTIONS,
      onChange: (next) => {
        const nextDb = (next || "data") as InspectorDatabase;
        const nextTable = inspectorTableAllowlist[nextDb][0] ?? "solicitudes_sh";
        patchFilters({ inspectorDatabase: nextDb, inspectorTable: nextTable });
        setInspectorPage(1);
        setSelectedRecordDetail(null);
      },
      onClear: () => {
        patchFilters({ inspectorDatabase: "data", inspectorTable: "solicitudes_sh" });
        setInspectorPage(1);
        setSelectedRecordDetail(null);
      },
    },
    {
      id: "table",
      label: "Tabla",
      kind: "select",
      value: filters.inspectorTable,
      options: availableTables.map((t) => ({ value: t, label: formatTableOptionLabel(t) })),
      onChange: (next) => {
        setFilter("inspectorTable", next || availableTables[0] || "solicitudes_sh");
        setInspectorPage(1);
        setSelectedRecordDetail(null);
      },
      onClear: () => {
        setFilter("inspectorTable", availableTables[0] || "solicitudes_sh");
        setInspectorPage(1);
        setSelectedRecordDetail(null);
      },
    },
  ];

  const logTokens: ReadonlyArray<FilterTokenDef> = [
    {
      id: "severity",
      label: "Nivel",
      kind: "select",
      value: filters.logSeverity === "all" ? "" : filters.logSeverity,
      options: LOG_SEVERITY_OPTIONS.filter((opt) => opt.value !== "all"),
      onChange: (next) => setFilter("logSeverity", next || "all"),
      onClear: () => setFilter("logSeverity", "all"),
    },
  ];

  const isInitialLoading = loading && !result && !operations;
  const totalInspectorColumns = result?.inspector.columns.length ?? 0;

  return (
    <UniversalPageLayout
      activeTab={tab}
      loading={showDelayedLoading}
      metricsLoading={isInitialLoading}
      onTabChange={handleTabChange}
      tabs={tabs}
      title="Administración del Sistema"
      filterBar={
        tab === "usuarios" ? (
          <UniversalFilterBar
            countLabel="usuarios"
            onClearAll={clearUserFilters}
            onSearchChange={(val) => setFilter("userSearch", val)}
            searchPlaceholder="Buscar usuario..."
            searchValue={filters.userSearch}
            tokens={userTokens}
            totalCount={result ? result.users.length : null}
            extraActions={
              <Button
                disabled={!canPublish || submitting}
                onClick={() => {
                  clearFeedback();
                  setUserEditingId(null);
                  setSubjectQuery("");
                  setSubjectMatches([]);
                  setUserForm({
                    email: "",
                    firstNames: "",
                    lastNames: null,
                    role: "Analista",
                    rut: null,
                    assistedRuts: null,
                  });
                  setUserModalOpen(true);
                }}
                size="sm"
                title={
                  canPublish
                    ? "Agregar usuario"
                    : "Requiere credencial de publicación activa en Seguridad"
                }
              >
                <Plus aria-hidden="true" className="mr-1 size-3.5" />
                Agregar usuario
              </Button>
            }
          />
        ) : tab === "database" ? (
          <UniversalFilterBar
            countLabel="registros"
            onClearAll={clearDatabaseFilters}
            onSearchChange={(val) => setFilter("inspectorSearch", val)}
            searchPlaceholder="Buscar en tabla SQL..."
            searchValue={filters.inspectorSearch}
            tokens={dbTokens}
            totalCount={result ? result.inspector.total : null}
          />
        ) : tab === "logs" ? (
          <UniversalFilterBar
            countLabel="eventos"
            onClearAll={clearLogFilters}
            onSearchChange={(val) => setFilter("logSearch", val)}
            searchPlaceholder="Buscar en logs..."
            searchValue={filters.logSearch}
            tokens={logTokens}
            totalCount={result ? result.logs.total : null}
            extraActions={
              <button
                className="inline-flex items-center gap-1 underline hover:text-primary"
                onClick={() => void load(true)}
                type="button"
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
                <span>Actualizar</span>
              </button>
            }
          />
        ) : undefined
      }
      metrics={
        tab === "sincronizacion"
          ? syncMetrics
          : tab === "auditoria"
            ? auditMetrics
            : tab === "usuarios"
              ? userMetrics
              : tab === "database"
                ? dbMetrics
                : tab === "seguridad"
                  ? securityMetrics
                  : logMetrics
      }
    >
      <div className="space-y-4 pt-3">
        {statusNotice ? (
          <div
            className="rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-xs text-success-strong"
            role="status"
          >
            {statusNotice}
          </div>
        ) : null}

        {mutationError ? (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger-strong"
            role="alert"
          >
            <span>
              {mutationError.code === "PUBLICATION_CONFLICT"
                ? `Conflicto de concurrencia detectado: ${mutationError.message}`
                : mutationError.message}
            </span>
            <button className="font-mono underline" onClick={() => void load(true)} type="button">
              Recargar
            </button>
          </div>
        ) : null}

        {isInitialLoading ? (
          <TableSkeleton visible={showDelayedLoading} />
        ) : error && !result ? (
          <ErrorState
            action={
              <Button onClick={() => void load(true)} size="sm" variant="secondary">
                Reintentar
              </Button>
            }
            description={error.message}
            title="Administración no disponible"
          />
        ) : tab === "sincronizacion" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
              <Button disabled={submitting} onClick={handleOpenExcelImport} size="sm">
                <FileSpreadsheet aria-hidden="true" className="mr-1.5 size-3.5" />
                Importar libro Excel (.xlsx)
              </Button>
              <Button
                disabled={submitting}
                onClick={() => void handleSyncData()}
                size="sm"
                variant="secondary"
              >
                <ArrowDownToLine aria-hidden="true" className="mr-1.5 size-3.5" />
                Actualizar data.db
              </Button>
              <Button
                disabled={submitting}
                onClick={() => void handleSyncUsers()}
                size="sm"
                variant="secondary"
              >
                <ArrowDownToLine aria-hidden="true" className="mr-1.5 size-3.5" />
                Actualizar users.db
              </Button>
              <Button
                disabled={submitting || !canPublish}
                onClick={() => void handlePublishSnapshot("data")}
                size="sm"
                title={
                  canPublish
                    ? "Publicar snapshot de data.db"
                    : "Requiere credencial de publicación activa en Seguridad"
                }
                variant="secondary"
              >
                <ArrowUpFromLine aria-hidden="true" className="mr-1.5 size-3.5" />
                Publicar data.db
              </Button>
              <Button
                disabled={submitting || !canPublish}
                onClick={() => void handlePublishSnapshot("users")}
                size="sm"
                title={
                  canPublish
                    ? "Publicar snapshot de users.db"
                    : "Requiere credencial de publicación activa en Seguridad"
                }
                variant="secondary"
              >
                <ArrowUpFromLine aria-hidden="true" className="mr-1.5 size-3.5" />
                Publicar users.db
              </Button>
            </div>
            {!canPublish ? (
              <p className="text-xs text-muted-foreground">
                Para publicar snapshots hacia SharePoint debes cargar la credencial de publicación
                en la pestaña Seguridad.
              </p>
            ) : null}
            <UniversalMasterDetail
              inspector={
                <UniversalInspectorLayout
                  ariaLabel={
                    selectedSyncHistory
                      ? `Sincronización Gen #${selectedSyncHistory.generation}`
                      : "Detalle de sincronización"
                  }
                  hasNext={syncInspectorNav.hasNext}
                  hasPrevious={syncInspectorNav.hasPrevious}
                  headerBadge={
                    selectedSyncHistory ? (
                      <StatusIndicator
                        label={formatSyncState(selectedSyncHistory.state)}
                        tone={syncStateTone(selectedSyncHistory.state)}
                      />
                    ) : undefined
                  }
                  onNext={syncInspectorNav.onNext}
                  onOpenChange={(open) => {
                    if (!open) setSelectedSyncHistory(null);
                  }}
                  onPrevious={syncInspectorNav.onPrevious}
                  open={selectedSyncHistory !== null}
                  positionLabel={syncInspectorNav.positionLabel}
                  subtitle={
                    selectedSyncHistory
                      ? formatDateTimeLabel(selectedSyncHistory.createdAt)
                      : undefined
                  }
                  title={
                    selectedSyncHistory
                      ? `Sincronización Gen #${selectedSyncHistory.generation}`
                      : "Detalle de sincronización"
                  }
                >
                  {selectedSyncHistory ? (
                    <dl className="grid grid-cols-1 gap-3 text-xs">
                      <div>
                        <dt className="font-mono uppercase text-muted-foreground">Base</dt>
                        <dd className="mt-1 font-mono">{selectedSyncHistory.kind}.db</dd>
                      </div>
                      <div>
                        <dt className="font-mono uppercase text-muted-foreground">Operación</dt>
                        <dd className="mt-1 font-medium">
                          {formatSyncDirection(selectedSyncHistory.direction)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono uppercase text-muted-foreground">ETag</dt>
                        <dd className="mt-1 break-all font-mono">{selectedSyncHistory.etag}</dd>
                      </div>
                      <div>
                        <dt className="font-mono uppercase text-muted-foreground">SHA-256</dt>
                        <dd className="mt-1 break-all font-mono">{selectedSyncHistory.sha256}</dd>
                      </div>
                      <div>
                        <dt className="font-mono uppercase text-muted-foreground">
                          ID de operación
                        </dt>
                        <dd className="mt-1 break-all font-mono">
                          {selectedSyncHistory.operationId}
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                </UniversalInspectorLayout>
              }
            >
              <UniversalTableLayout
                columns={syncColumns}
                emptyMessage="Sin operaciones de sincronización registradas."
                getRowKey={(row) => row.id}
                onRowClick={setSelectedSyncHistory}
                rows={operations?.syncHistory.items ?? []}
                selectedRowKey={selectedSyncHistory?.id ?? null}
              />
            </UniversalMasterDetail>
            {operations?.syncHistory.hasMore ? (
              <div className="flex justify-center">
                <Button
                  disabled={loading}
                  onClick={() => setSyncHistoryLimit((prev) => prev + 20)}
                  size="sm"
                  variant="secondary"
                >
                  Cargar más operaciones
                </Button>
              </div>
            ) : null}
          </div>
        ) : tab === "auditoria" ? (
          <div className="space-y-4">
            <section
              aria-label="Valores actuales del sistema"
              className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3 text-xs"
            >
              <div className="space-y-0.5 text-muted-foreground">
                <p>
                  Controles semanales históricos frente al estado actual calculado en la base (
                  {liveAuditTotal} solicitudes).
                </p>
                {latestSavedAudit && auditTotalDelta !== null ? (
                  <p className="font-mono text-foreground">
                    Último corte ({formatShortDate(latestSavedAudit.occurredAt)}):{" "}
                    {latestSavedAudit.total} · Diferencia actual:{" "}
                    {auditTotalDelta > 0
                      ? `+${auditTotalDelta}`
                      : auditTotalDelta === 0
                        ? "Sin cambios"
                        : String(auditTotalDelta)}
                  </p>
                ) : null}
              </div>
              <Button
                onClick={() => {
                  clearFeedback();
                  setAuditForm({
                    id: null,
                    expectedEtag: null,
                    initialStatus: null,
                    initialOccurredAt: null,
                    occurredAt: formatCurrentLocalDateTime(),
                    entered: null,
                    accepted: null,
                    rejected: null,
                    suspended: null,
                    cancelled: null,
                    delegated: null,
                    published: null,
                    status: "En revisión",
                  });
                  setAuditModalOpen(true);
                }}
                size="sm"
              >
                <Plus aria-hidden="true" className="mr-1 size-3.5" />
                Registrar control semanal
              </Button>
            </section>
            {monthlyVolumeChartData.length > 0 ? (
              <section aria-label="Evolución histórica mensual" className="space-y-2">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Evolución Histórica (Mensual)
                </h2>
                <UniversalSplitLayout
                  left={
                    <AccessibleGroupedBarChart
                      categoryKey="month"
                      data={monthlyVolumeChartData}
                      series={[
                        { key: "total", label: "Total", fillVar: "var(--chart-1)" },
                        { key: "accepted", label: "Aceptada", fillVar: "var(--chart-2)" },
                        { key: "published", label: "Publicada", fillVar: "var(--chart-3)" },
                      ]}
                      summary="Evolución mensual de total acumulado, aceptadas y publicadas en los cortes."
                      title="Progresión Mensual (Cierres)"
                    />
                  }
                  ratio="6-6"
                  right={
                    <AccessibleGroupedBarChart
                      categoryKey="month"
                      data={monthlyBreakdownChartData}
                      series={[
                        { key: "rejected", label: "Rechazada", fillVar: "var(--danger)" },
                        { key: "delegated", label: "Encomendada", fillVar: "var(--chart-2)" },
                        {
                          key: "cancelled",
                          label: "Cancelada",
                          fillVar: "var(--muted-foreground)",
                        },
                        { key: "entered", label: "Ingresada", fillVar: "var(--warning)" },
                      ]}
                      summary="Desglose mensual de solicitudes rechazadas, encomendadas, canceladas e ingresadas."
                      title="Desglose Mensual por Estado"
                    />
                  }
                />
              </section>
            ) : null}
            <CollapsibleAuditSection
              ariaLabel="Progresión Mensual"
              countLabel={`${monthlyAuditRows.length} ${monthlyAuditRows.length === 1 ? "mes" : "meses"}`}
              onToggle={() => setMonthlySectionOpen((prev) => !prev)}
              open={monthlySectionOpen}
              title="Progresión Mensual (Cierres de mes)"
            >
              <UniversalTableLayout
                columns={monthlyAuditColumns}
                emptyMessage="Sin datos mensuales disponibles."
                getRowKey={(row) => row.id}
                rows={monthlyAuditRows}
              />
            </CollapsibleAuditSection>
            <CollapsibleAuditSection
              ariaLabel="Registro Histórico Semanal"
              countLabel={`${result?.auditTotal ?? 0} ${(result?.auditTotal ?? 0) === 1 ? "corte" : "cortes"}`}
              onToggle={() => setWeeklySectionOpen((prev) => !prev)}
              open={weeklySectionOpen}
              title="Registro Histórico Semanal"
            >
              <UniversalTableLayout
                columns={auditColumns}
                emptyMessage="Sin cortes semanales registrados."
                getRowKey={(row) => row.id}
                onPageChange={setAuditPage}
                page={auditPage}
                pageSize={10}
                rows={result?.audits ?? []}
                totalItems={result?.auditTotal ?? 0}
              />
            </CollapsibleAuditSection>
          </div>
        ) : tab === "usuarios" ? (
          <div className="space-y-3">
            {!canPublish ? (
              <p className="text-xs text-muted-foreground">
                Para crear, editar o eliminar usuarios debes cargar la credencial de publicación en
                la pestaña Seguridad.
              </p>
            ) : null}
            {result &&
            result.userSummary.total > result.users.length &&
            !debouncedFilters.userSearch &&
            !debouncedFilters.role ? (
              <p className="text-xs text-muted-foreground">
                Se muestran los primeros {result.users.length} de {result.userSummary.total}{" "}
                usuarios. Usa la búsqueda o el filtro de rol para acotar el listado.
              </p>
            ) : null}
            <UniversalTableLayout
              columns={userColumns}
              emptyMessage="No hay usuarios coincidentes."
              getRowKey={(row) => row.id}
              rows={result?.users ?? []}
            />
          </div>
        ) : tab === "database" ? (
          <div className="space-y-4">
            <section
              aria-label="Salud de bases de datos"
              className="flex flex-wrap items-center gap-2 border-b border-border pb-3"
            >
              {(result?.databaseHealth ?? []).map((db) => (
                <Button
                  disabled={submitting}
                  key={db.database}
                  onClick={() => void handleBackupDatabase(db.database, db.fileName)}
                  size="sm"
                  variant="secondary"
                >
                  <DatabaseBackup aria-hidden="true" className="mr-1.5 size-3.5" />
                  Respaldar {db.fileName}
                </Button>
              ))}
            </section>
            {totalInspectorColumns > 5 ? (
              <p className="text-xs text-muted-foreground">
                Mostrando 5 de {totalInspectorColumns} columnas en vista previa. Selecciona
                cualquier fila para inspeccionar todos los campos.
              </p>
            ) : null}
            <UniversalMasterDetail
              inspector={
                <UniversalInspectorLayout
                  ariaLabel={selectedRecordDetail?.title ?? "Detalle del registro"}
                  hasNext={dbInspectorNav.hasNext}
                  hasPrevious={dbInspectorNav.hasPrevious}
                  onNext={dbInspectorNav.onNext}
                  onOpenChange={(open) => {
                    if (!open) setSelectedRecordDetail(null);
                  }}
                  onPrevious={dbInspectorNav.onPrevious}
                  open={tab === "database" && selectedRecordDetail !== null}
                  positionLabel={dbInspectorNav.positionLabel}
                  subtitle={selectedRecordDetail?.subtitle}
                  title={selectedRecordDetail?.title ?? "Detalle del registro"}
                >
                  {selectedRecordDetail ? (
                    <dl className="grid grid-cols-1 gap-3 text-xs">
                      {Object.entries(selectedRecordDetail.record)
                        .filter(([key]) => key !== "__rowKey")
                        .map(([key, val]) => (
                          <div key={key}>
                            <dt className="font-mono uppercase text-muted-foreground">{key}</dt>
                            <dd className="mt-0.5 break-all text-foreground">
                              {String(val ?? "—")}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  ) : null}
                </UniversalInspectorLayout>
              }
            >
              <UniversalTableLayout
                columns={inspectorColumns}
                emptyMessage="Sin registros en la tabla seleccionada."
                getRowKey={(row) => row.__rowKey}
                onPageChange={setInspectorPage}
                onRowClick={openInspectorRow}
                page={inspectorPage}
                pageSize={10}
                rows={inspectorRows}
                selectedRowKey={selectedRecordDetail?.rowKey ?? null}
                totalItems={result?.inspector.total ?? 0}
              />
            </UniversalMasterDetail>
          </div>
        ) : tab === "seguridad" ? (
          <form
            className="space-y-4 border-b border-border pb-4 text-xs"
            onSubmit={(e) => void handleImportCredential(e)}
          >
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-foreground">Credencial de publicación</h2>
              <p className="text-muted-foreground">
                Habilita la publicación de snapshots hacia SharePoint y la gestión de usuarios. Al
                importar se abrirá el selector de archivos del sistema para cargar tu credencial.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1 text-xs font-medium">
                <span>Contraseña de la credencial</span>
                <Input
                  onChange={(event) => setCredentialPassword(event.target.value)}
                  placeholder="Ingresa la contraseña"
                  required
                  type="password"
                  value={credentialPassword}
                />
              </label>
              <Button disabled={submitting} size="sm" type="submit">
                <KeyRound aria-hidden="true" className="mr-1.5 size-3.5" />
                {operations?.credentialStatus.credentialReady
                  ? "Reemplazar credencial"
                  : "Importar credencial"}
              </Button>
            </div>
          </form>
        ) : (
          <UniversalMasterDetail
            inspector={
              <UniversalInspectorLayout
                ariaLabel={selectedRecordDetail?.title ?? "Detalle del evento"}
                hasNext={logInspectorNav.hasNext}
                hasPrevious={logInspectorNav.hasPrevious}
                onNext={logInspectorNav.onNext}
                onOpenChange={(open) => {
                  if (!open) setSelectedRecordDetail(null);
                }}
                onPrevious={logInspectorNav.onPrevious}
                open={tab === "logs" && selectedRecordDetail !== null}
                positionLabel={logInspectorNav.positionLabel}
                subtitle={selectedRecordDetail?.subtitle}
                title={selectedRecordDetail?.title ?? "Detalle del evento"}
              >
                {selectedRecordDetail ? (
                  <dl className="grid grid-cols-1 gap-3 text-xs">
                    {Object.entries(selectedRecordDetail.record)
                      .filter(([key]) => key !== "__rowKey")
                      .map(([key, val]) => (
                        <div key={key}>
                          <dt className="font-mono uppercase text-muted-foreground">{key}</dt>
                          <dd className="mt-0.5 break-all text-foreground">{String(val ?? "—")}</dd>
                        </div>
                      ))}
                  </dl>
                ) : null}
              </UniversalInspectorLayout>
            }
          >
            <UniversalTableLayout
              columns={logColumns}
              emptyMessage="No hay eventos en la bitácora."
              getRowKey={(row) => row.id}
              onPageChange={setLogPage}
              onRowClick={openLogEntry}
              page={logPage}
              pageSize={10}
              rows={result?.logs.items ?? []}
              selectedRowKey={selectedRecordDetail?.rowKey ?? null}
              totalItems={result?.logs.total ?? 0}
            />
          </UniversalMasterDetail>
        )}
      </div>

      <AdminModals
        auditForm={auditForm}
        auditModalOpen={auditModalOpen}
        auditSnapshot={result?.auditSnapshot ?? null}
        auditSubmitting={submitting}
        confirmState={confirmDialog}
        confirmSubmitting={submitting}
        excelImportState={excelImportState}
        onAuditFormChange={setAuditForm}
        onAuditModalChange={setAuditModalOpen}
        onCloseConfirm={() => setConfirmDialog(null)}
        onCloseExcelImport={() =>
          setExcelImportState((prev) => ({
            ...prev,
            open: false,
            grantId: null,
          }))
        }
        onConfirmExcelImport={() => void handleConfirmExcelImport()}
        onRetryExcelImport={() =>
          setExcelImportState((prev) => ({
            ...prev,
            phase: "confirm",
            fileName: null,
            grantId: null,
            progress: 0,
            stageLabel: "",
            errorMessage: null,
          }))
        }
        onSelectExcelImportFile={() => void handleSelectExcelImportFile()}
        onSubjectQueryChange={setSubjectQuery}
        onSubmitAudit={(e) => void handleSubmitAudit(e)}
        onSubmitUser={(e) => void handleSubmitUser(e)}
        onUserFormChange={setUserForm}
        onUserModalChange={setUserModalOpen}
        subjectMatches={subjectMatches}
        subjectQuery={subjectQuery}
        userEditingId={userEditingId}
        userForm={userForm}
        userModalOpen={userModalOpen}
        userSubmitting={submitting}
      />
    </UniversalPageLayout>
  );
}
