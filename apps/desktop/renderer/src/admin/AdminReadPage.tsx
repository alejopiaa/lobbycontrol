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
  TableSkeleton,
  UniversalFilterBar,
  UniversalPageLayout,
  type EditorialTabItem,
  type FilterTokenDef,
} from "@lobbycontrol/ui";
import { Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSession } from "../session/SessionContext";
import { formatLocalDateTime, formatShortDate } from "../shared/status-semantics";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { useQueryFilters } from "../shared/use-query-filters";
import {
  DATABASE_OPTIONS,
  EMPTY_ADMIN_FILTERS,
  LOG_SEVERITY_OPTIONS,
  ROLE_OPTIONS,
  adminFailure,
  buildAuditMetrics,
  buildDbMetrics,
  buildLogMetrics,
  buildSecurityMetrics,
  buildSyncMetrics,
  buildUserMetrics,
  computeMonthlyAuditRows,
  defaultAdminService,
  formatDateTimeLabel,
  formatTableOptionLabel,
  logSeverityLabel,
  type AdminFilterState,
  type AdminRecordDetailModalState,
  type AdminTab,
  type InspectorRow,
  type SyncHistoryEntry,
} from "./admin-helpers";
import { AdminAuditTab } from "./AdminAuditTab";
import { AdminDatabaseTab } from "./AdminDatabaseTab";
import { AdminLogsTab } from "./AdminLogsTab";
import {
  AdminModals,
  type AdminConfirmModalState,
  type AuditFormState,
  type ExcelImportModalState,
} from "./AdminModals";
import { AdminSecurityTab } from "./AdminSecurityTab";
import { AdminSyncTab } from "./AdminSyncTab";
import { AdminUsersTab } from "./AdminUsersTab";
import {
  hasAuditIncompleteFields,
  hasAuditSnapshotDiscrepancy,
  isAuditLiveCheckActive,
} from "./audit-utils";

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
  const service = useMemo(() => suppliedService ?? defaultAdminService(), [suppliedService]);
  const [tab, setTab] = useState<AdminTab>("sincronizacion");

  const [auditPage, setAuditPage] = useState(1);
  const [monthlySectionOpen, setMonthlySectionOpen] = useState(false);
  const [weeklySectionOpen, setWeeklySectionOpen] = useState(true);
  const [inspectorPage, setInspectorPage] = useState(1);
  const [logPage, setLogPage] = useState(1);
  const [logsSubTab, setLogsSubTab] = useState<"events" | "sync">("events");
  const [syncHistoryPage, setSyncHistoryPage] = useState(1);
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
    occurredAt: formatLocalDateTime(),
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
  const excelProgressTimerRef = useRef<number | null>(null);

  const clearExcelProgressTimer = useCallback(() => {
    if (excelProgressTimerRef.current !== null) {
      window.clearInterval(excelProgressTimerRef.current);
      excelProgressTimerRef.current = null;
    }
  }, []);

  const releaseGrantSafely = useCallback(async (grantId: string | null | undefined) => {
    if (!grantId) return;
    await window.lobbyControl?.desktop?.releaseFileGrant?.(grantId).catch(() => undefined);
  }, []);

  useEffect(() => () => clearExcelProgressTimer(), [clearExcelProgressTimer]);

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

        if (opsOutcome.status === "fulfilled") setOperations(opsOutcome.value);
        if (readOutcome.status === "fulfilled") {
          hasResultRef.current = true;
          setResult(readOutcome.value);
          if (opsOutcome.status === "rejected") {
            setMutationError(adminFailure(opsOutcome.reason));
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
            setMutationError(adminFailure(caught));
          } else {
            hasResultRef.current = false;
            setResult(null);
            setError(adminFailure(caught));
          }
        }
      } finally {
        if (requestVersion.current === version) setLoading(false);
      }
    },
    [query, service, syncHistoryLimit],
  );

  const isDirectAdmin = session?.role === "Administrador" && !session.representation;

  useEffect(() => {
    if (!isDirectAdmin) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      requestVersion.current += 1;
    };
  }, [isDirectAdmin, load]);

  // Reconciliación silenciosa con SharePoint al entrar a Administración sin bloquear el render inicial.
  useEffect(() => {
    if (!isDirectAdmin) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const initialQuery = latestQueryRef.current ?? query;
      const mountVersion = requestVersion.current;
      void Promise.allSettled([
        service.read(initialQuery),
        service.readOperations({ limit: syncHistoryLimit, offset: 0 }),
      ])
        .then(async ([readOutcome, opsOutcome]) => {
          if (!active) return;
          if (opsOutcome.status === "fulfilled") setOperations(opsOutcome.value);
          if (readOutcome.status !== "fulfilled") return;
          if (requestVersion.current === mountVersion) {
            hasResultRef.current = true;
            setError(null);
            setResult(readOutcome.value);
            return;
          }
          const activeVersion = requestVersion.current;
          const currentQuery = latestQueryRef.current ?? initialQuery;
          const [refreshedRead, refreshedOps] = await Promise.allSettled([
            service.read({ ...currentQuery, skipRemoteSync: true }),
            service.readOperations({ limit: syncHistoryLimit, offset: 0 }),
          ]);
          if (active && requestVersion.current === activeVersion) {
            if (refreshedOps.status === "fulfilled") setOperations(refreshedOps.value);
            if (refreshedRead.status === "fulfilled") {
              hasResultRef.current = true;
              setError(null);
              setResult(refreshedRead.value);
            }
          }
        })
        .catch(() => undefined);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDirectAdmin, service]);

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
      const nextError = adminFailure(caught);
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
              const nextError = adminFailure(caught);
              setMutationError(nextError);
              if (nextError.code === "PUBLICATION_CONFLICT") await load(true, false);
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
        ? await service.updateUser({ ...payload, id: userEditingId } satisfies AdminUserUpdateInput)
        : await service.createUser(payload);
      setUserModalOpen(false);
      setStatusNotice(userEditingId ? "Usuario actualizado." : "Usuario creado.");
      if (saved.requiresLogin) {
        window.location.reload();
        return;
      }
      await load();
    } catch (caught) {
      setMutationError(adminFailure(caught));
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
              setMutationError(adminFailure(caught));
            } finally {
              setSubmitting(false);
            }
          })();
        },
      });
    },
    [load, service],
  );

  const confirmAndRunSnapshot = (params: {
    readonly title: string;
    readonly description: string;
    readonly confirmLabel: string;
    readonly task: () => Promise<string>;
  }) => {
    if (session?.role !== "Administrador" || submitting) return;
    setConfirmDialog({
      open: true,
      title: params.title,
      description: params.description,
      confirmLabel: params.confirmLabel,
      onConfirm: () => {
        setConfirmDialog(null);
        void (async () => {
          setSubmitting(true);
          clearFeedback();
          try {
            const notice = await params.task();
            setStatusNotice(notice);
            await load();
          } catch (caught) {
            setMutationError(adminFailure(caught));
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  const handleSelectExcelImportFile = async () => {
    clearFeedback();
    const previousGrantId = excelImportState.grantId;
    try {
      const selection = await service.selectOpenFile({ purpose: "excel-import" });
      if (selection.cancelled || !selection.grantId) return;
      if (previousGrantId && previousGrantId !== selection.grantId) {
        void releaseGrantSafely(previousGrantId);
      }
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
        errorMessage: adminFailure(caught).message,
      }));
    }
  };

  const handleConfirmExcelImport = async () => {
    const grantId = excelImportState.grantId;
    if (!grantId) return;
    const fileLabel = excelImportState.fileName ?? "libro.xlsx";
    setSubmitting(true);
    clearFeedback();
    clearExcelProgressTimer();
    setExcelImportState((prev) => ({
      ...prev,
      phase: "running",
      progress: 20,
      stageLabel: "Validando estructura y hojas del libro...",
      errorMessage: null,
    }));

    excelProgressTimerRef.current = window.setInterval(() => {
      setExcelImportState((prev) => {
        if (prev.phase !== "running") return prev;
        const nextProgress = Math.min(82, prev.progress + 12);
        return {
          ...prev,
          progress: nextProgress,
          stageLabel:
            nextProgress >= 55
              ? "Instalando nueva generación en data.db..."
              : "Procesando registros del libro Excel...",
        };
      });
    }, 350);

    try {
      const imported = await service.importData({ grantId });
      clearExcelProgressTimer();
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
      clearExcelProgressTimer();
      setExcelImportState((prev) => ({
        ...prev,
        phase: "error",
        grantId: null,
        errorMessage: adminFailure(caught).message,
      }));
    } finally {
      clearExcelProgressTimer();
      await releaseGrantSafely(grantId);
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
      setMutationError(adminFailure(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackupDatabase = async (database: InspectorDatabase, fileName: string) => {
    setSubmitting(true);
    clearFeedback();
    let grantId: string | undefined;
    try {
      const selection = await service.selectBackupTarget({
        purpose: "database-backup",
        defaultName: `respaldo-${fileName}`,
      });
      if (selection.cancelled || !selection.grantId) return;
      grantId = selection.grantId;
      await service.backupDatabase({ grantId, database });
      setStatusNotice(`Respaldo creado: ${selection.fileName ?? fileName}`);
    } catch (caught) {
      setMutationError(adminFailure(caught));
    } finally {
      await releaseGrantSafely(grantId);
      setSubmitting(false);
    }
  };

  const canPublish = Boolean(session?.canPublish);
  const monthlyAuditRows = useMemo(() => computeMonthlyAuditRows(result), [result]);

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

  const liveAuditTotal = result
    ? result.auditSnapshot.entered +
      result.auditSnapshot.accepted +
      result.auditSnapshot.rejected +
      result.auditSnapshot.suspended +
      result.auditSnapshot.cancelled +
      result.auditSnapshot.delegated
    : 0;
  const latestSavedAudit =
    result?.auditMonthly?.[0] ?? (auditPage === 1 ? (result?.audits[0] ?? null) : null);
  const auditTotalDelta = latestSavedAudit ? liveAuditTotal - latestSavedAudit.total : null;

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
        patchFilters({
          inspectorDatabase: nextDb,
          inspectorTable: inspectorTableAllowlist[nextDb][0] ?? "solicitudes_sh",
        });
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
            onClearAll={() => patchFilters({ userSearch: "", role: "" })}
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
            onClearAll={() => {
              patchFilters({
                inspectorDatabase: "data",
                inspectorTable: "solicitudes_sh",
                inspectorSearch: "",
              });
              setInspectorPage(1);
              setSelectedRecordDetail(null);
            }}
            onSearchChange={(val) => setFilter("inspectorSearch", val)}
            searchPlaceholder="Buscar en tabla SQL..."
            searchValue={filters.inspectorSearch}
            tokens={dbTokens}
            totalCount={result ? result.inspector.total : null}
          />
        ) : tab === "logs" && logsSubTab === "events" ? (
          <UniversalFilterBar
            countLabel="eventos"
            onClearAll={() => {
              patchFilters({ logSeverity: "all", logSearch: "" });
              setLogPage(1);
              setSelectedRecordDetail(null);
            }}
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
          ? buildSyncMetrics({ operations, result, lastImportResult, lastImportFileName })
          : tab === "auditoria"
            ? buildAuditMetrics(result)
            : tab === "usuarios"
              ? buildUserMetrics(result)
              : tab === "database"
                ? buildDbMetrics(result)
                : tab === "seguridad"
                  ? buildSecurityMetrics(operations)
                  : buildLogMetrics(result)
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
          <AdminSyncTab
            canPublish={canPublish}
            lastImport={result?.lastImport ?? null}
            lastImportFileName={lastImportFileName}
            lastImportResult={lastImportResult}
            onInspectSyncHistory={(entry) => {
              handleTabChange("logs");
              setLogsSubTab("sync");
              setSyncHistoryPage(1);
              setSelectedSyncHistory(entry);
            }}
            onOpenDatabase={() => handleTabChange("database")}
            onOpenExcelImport={() => {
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
            }}
            onOpenSecurity={() => handleTabChange("seguridad")}
            onOpenSyncLogs={() => {
              handleTabChange("logs");
              setLogsSubTab("sync");
              setSyncHistoryPage(1);
            }}
            onPublishSnapshot={(kind) =>
              confirmAndRunSnapshot({
                title: kind === "data" ? "Publicar data.db" : "Publicar users.db",
                description: `¿Publicar una nueva generación firmada de ${kind === "data" ? "data.db (datos de Lobby)" : "users.db (usuarios)"} hacia SharePoint?`,
                confirmLabel: kind === "data" ? "Publicar data.db" : "Publicar users.db",
                task: async () => {
                  const receipt =
                    kind === "data" ? await service.publishData() : await service.publishUsers();
                  return `Snapshot ${kind}.db publicado en SharePoint (Gen #${receipt.generation}).`;
                },
              })
            }
            onSyncData={() =>
              confirmAndRunSnapshot({
                title: "Actualizar data.db",
                description:
                  "¿Descargar el snapshot firmado de data.db desde SharePoint y actualizar la copia local?",
                confirmLabel: "Actualizar data.db",
                task: async () => {
                  await service.syncData();
                  return "Base de Lobby actualizada desde SharePoint.";
                },
              })
            }
            onSyncUsers={() =>
              confirmAndRunSnapshot({
                title: "Actualizar users.db",
                description:
                  "¿Descargar el snapshot firmado de users.db desde SharePoint y actualizar la copia local?",
                confirmLabel: "Actualizar users.db",
                task: async () => {
                  await service.syncUsers();
                  return "Base de usuarios actualizada desde SharePoint.";
                },
              })
            }
            submitting={submitting}
            syncHistoryItems={operations?.syncHistory.items ?? []}
            syncStates={operations?.syncStatus.states ?? []}
          />
        ) : tab === "auditoria" ? (
          <AdminAuditTab
            auditPage={auditPage}
            auditSnapshot={result?.auditSnapshot ?? null}
            auditTotal={result?.auditTotal ?? 0}
            auditTotalDelta={auditTotalDelta}
            audits={result?.audits ?? []}
            latestSavedAudit={latestSavedAudit}
            liveAuditTotal={liveAuditTotal}
            monthlyAuditRows={monthlyAuditRows}
            monthlySectionOpen={monthlySectionOpen}
            onAuditPageChange={setAuditPage}
            onDeleteAudit={handleDeleteAudit}
            onEditAudit={(row) => {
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
            onNewAudit={() => {
              clearFeedback();
              setAuditForm({
                id: null,
                expectedEtag: null,
                initialStatus: null,
                initialOccurredAt: null,
                occurredAt: formatLocalDateTime(),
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
            onToggleMonthlySection={() => setMonthlySectionOpen((prev) => !prev)}
            onToggleWeeklySection={() => setWeeklySectionOpen((prev) => !prev)}
            weeklySectionOpen={weeklySectionOpen}
          />
        ) : tab === "usuarios" ? (
          <AdminUsersTab
            canPublish={canPublish}
            hasSearchOrRoleFilter={Boolean(debouncedFilters.userSearch || debouncedFilters.role)}
            onDeleteUser={handleDeleteUser}
            onEditUser={(row) => {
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
            submitting={submitting}
            userTotal={result?.userSummary.total ?? 0}
            users={result?.users ?? []}
          />
        ) : tab === "database" ? (
          <AdminDatabaseTab
            databaseHealth={result?.databaseHealth ?? []}
            inspectorColumnsRaw={result?.inspector.columns ?? []}
            inspectorNav={dbInspectorNav}
            inspectorPage={inspectorPage}
            inspectorRows={inspectorRows}
            inspectorTotal={result?.inspector.total ?? 0}
            onBackupDatabase={(database, fileName) => void handleBackupDatabase(database, fileName)}
            onCloseDetail={() => setSelectedRecordDetail(null)}
            onInspectorPageChange={setInspectorPage}
            onOpenInspectorRow={openInspectorRow}
            selectedRecordDetail={selectedRecordDetail}
            submitting={submitting}
            totalInspectorColumns={result?.inspector.columns.length ?? 0}
          />
        ) : tab === "seguridad" ? (
          <AdminSecurityTab
            credentialPassword={credentialPassword}
            credentialReady={Boolean(operations?.credentialStatus.credentialReady)}
            onPasswordChange={setCredentialPassword}
            onSubmitCredential={(e) => void handleImportCredential(e)}
            submitting={submitting}
          />
        ) : (
          <AdminLogsTab
            activeSubTab={logsSubTab}
            inspectorNav={logInspectorNav}
            loading={loading}
            logItems={result?.logs.items ?? []}
            logPage={logPage}
            logTotal={result?.logs.total ?? 0}
            onCloseDetail={() => setSelectedRecordDetail(null)}
            onLoadMoreSyncHistory={() => setSyncHistoryLimit((prev) => prev + 20)}
            onLogPageChange={setLogPage}
            onOpenLogEntry={openLogEntry}
            onSelectSyncHistory={setSelectedSyncHistory}
            onSubTabChange={(nextSubTab) => {
              setLogsSubTab(nextSubTab);
              setSelectedRecordDetail(null);
              setSelectedSyncHistory(null);
            }}
            onSyncHistoryPageChange={setSyncHistoryPage}
            selectedRecordDetail={selectedRecordDetail}
            selectedSyncHistory={selectedSyncHistory}
            syncHistoryHasMore={Boolean(operations?.syncHistory.hasMore)}
            syncHistoryItems={operations?.syncHistory.items ?? []}
            syncHistoryPage={syncHistoryPage}
            syncInspectorNav={syncInspectorNav}
          />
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
        mutationErrorText={
          mutationError
            ? mutationError.code === "PUBLICATION_CONFLICT"
              ? `Conflicto de concurrencia detectado: ${mutationError.message}`
              : mutationError.message
            : null
        }
        onAuditFormChange={setAuditForm}
        onAuditModalChange={setAuditModalOpen}
        onCloseConfirm={() => setConfirmDialog(null)}
        onCloseExcelImport={() => {
          void releaseGrantSafely(excelImportState.grantId);
          setExcelImportState((prev) => ({
            ...prev,
            open: false,
            grantId: null,
          }));
        }}
        onConfirmExcelImport={() => void handleConfirmExcelImport()}
        onRetryExcelImport={() => {
          void releaseGrantSafely(excelImportState.grantId);
          setExcelImportState((prev) => ({
            ...prev,
            phase: "confirm",
            fileName: null,
            grantId: null,
            progress: 0,
            stageLabel: "",
            errorMessage: null,
          }));
        }}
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
