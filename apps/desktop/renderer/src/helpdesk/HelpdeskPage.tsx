import {
  ApplicationError,
  HelpdeskApplicationService,
  type HelpdeskGateway,
} from "@lobbycontrol/application";
import type {
  HelpdeskCatalogItem,
  HelpdeskContact,
  HelpdeskDepartment,
  HelpdeskReadInput,
  HelpdeskReadResult,
  HelpdeskTicket,
} from "@lobbycontrol/contracts";
import {
  AccessibleBarChart,
  Button,
  EmptyState,
  ErrorState,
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
import { ArrowDown, ArrowUp, GitMerge, Mail, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useSession } from "../session/SessionContext";
import {
  describeActiveFilterTokens,
  joinCellLines,
  sanitizePdfDocumentModel,
} from "../shared/export-helpers";
import { useExportModal } from "../shared/ExportConfirmationModal";
import { CopyableFolio } from "../shared/CopyableFolio";
import { formatShortDate } from "../shared/status-semantics";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { usePagination } from "../shared/use-pagination";
import { useQueryFilters } from "../shared/use-query-filters";
import {
  HelpdeskModals,
  type CategoryFormState,
  type ContactFormState,
  type DepartmentFormState,
  type EntryFormState,
} from "./HelpdeskModals";

type HelpdeskTab = "bitacora" | "directorio" | "categorias" | "direcciones";

type HelpdeskFilterState = {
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

const EMPTY_HELPDESK_FILTERS: HelpdeskFilterState = {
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

const CHANNEL_OPTIONS = [
  { value: "correo", label: "Correo" },
  { value: "telefono", label: "Teléfono" },
  { value: "presencial", label: "Presencial" },
  { value: "teams", label: "Teams" },
];

const STATUS_OPTIONS = [
  { value: "resuelta", label: "Resuelta" },
  { value: "pendiente", label: "Pendiente" },
  { value: "seguimiento", label: "En seguimiento" },
];

const emptyEntryForm: EntryFormState = {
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

const emptyContactForm: ContactFormState = {
  id: null,
  expectedEtag: null,
  name: "",
  department: "",
  email: "",
  phone: "",
  notes: "",
};

const emptyCategoryForm: CategoryFormState = {
  id: null,
  expectedEtag: null,
  name: "",
  description: "",
};

const emptyDepartmentForm: DepartmentFormState = {
  id: null,
  expectedEtag: null,
  acronym: "",
  name: "",
};

function defaultService(): HelpdeskApplicationService {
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

function nowLocalDateTime(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function failure(error: unknown): ApplicationError {
  return error instanceof ApplicationError
    ? error
    : new ApplicationError(
        "HELPDESK_UNAVAILABLE",
        "No fue posible completar la operación en la mesa de ayuda.",
        true,
        crypto.randomUUID(),
      );
}

function CatalogRowActions({
  canMoveDown,
  canMoveUp,
  entityLabel,
  onDelete,
  onEdit,
  onMoveDown,
  onMoveUp,
}: {
  readonly entityLabel: string;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}) {
  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        aria-label={`Subir ${entityLabel}`}
        className="rounded-sm p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
        disabled={!canMoveUp}
        onClick={onMoveUp}
        type="button"
      >
        <ArrowUp aria-hidden="true" className="size-3.5" />
      </button>
      <button
        aria-label={`Bajar ${entityLabel}`}
        className="rounded-sm p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
        disabled={!canMoveDown}
        onClick={onMoveDown}
        type="button"
      >
        <ArrowDown aria-hidden="true" className="size-3.5" />
      </button>
      <button
        aria-label={`Editar ${entityLabel}`}
        className="rounded-sm p-1 text-muted-foreground hover:bg-muted"
        onClick={onEdit}
        type="button"
      >
        <Pencil aria-hidden="true" className="size-3.5" />
      </button>
      <button
        aria-label={`Eliminar ${entityLabel}`}
        className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-danger"
        onClick={onDelete}
        type="button"
      >
        <Trash2 aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}

/**
 * Módulo completo de mesa de ayuda: bitácora paginada de atenciones, directorio de contactos con fusión,
 * catálogos reordenables de categorías y direcciones, y exportación Excel/PDF.
 *
 * @param props - Propiedades opcionales del módulo.
 * @param props.service - Servicio de aplicación inyectable para pruebas unitarias.
 */
export function HelpdeskPage({
  service: suppliedService,
}: {
  readonly service?: HelpdeskApplicationService | undefined;
}) {
  const { session } = useSession();
  const [searchParams] = useSearchParams();
  const service = useMemo(() => suppliedService ?? defaultService(), [suppliedService]);
  const { exporting: exportingTickets, exportModal, openExport } = useExportModal();
  const [tab, setTab] = useState<HelpdeskTab>("bitacora");
  const { page, pageSize, resetPage, setPage } = usePagination(10);

  const initialFolioSeed = searchParams.get("folio") ?? "";
  const [seedFilters] = useState<Partial<HelpdeskFilterState>>(() =>
    initialFolioSeed ? { ticketSearch: initialFolioSeed } : {},
  );

  const { clearAll, debouncedFilters, filters, setFilter } = useQueryFilters<HelpdeskFilterState>({
    initialFilters: EMPTY_HELPDESK_FILTERS,
    seedFilters,
    debounceKeys: ["ticketSearch", "contactSearch"],
    onFiltersResetPage: resetPage,
  });

  const [result, setResult] = useState<HelpdeskReadResult | null>(null);
  const [selected, setSelected] = useState<HelpdeskTicket | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApplicationError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mutationNotice, setMutationNotice] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<ApplicationError | null>(null);
  const [lastArtifactId, setLastArtifactId] = useState<string | null>(null);

  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [entryForm, setEntryForm] = useState<EntryFormState>(emptyEntryForm);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactForm, setContactForm] = useState<ContactFormState>(emptyContactForm);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeSourceId, setMergeSourceId] = useState("");
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [categoryForm, setCategoryForm] = useState<CategoryFormState>(emptyCategoryForm);
  const [departmentModalOpen, setDepartmentModalOpen] = useState(false);
  const [departmentForm, setDepartmentForm] = useState<DepartmentFormState>(emptyDepartmentForm);

  const requestVersion = useRef(0);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);

  const query = useMemo<HelpdeskReadInput>(
    () => ({
      page,
      limit: pageSize,
      ticketSearch: debouncedFilters.ticketSearch,
      channel: debouncedFilters.channel,
      category: debouncedFilters.category,
      department: debouncedFilters.department,
      status: debouncedFilters.status,
      dateFrom: debouncedFilters.dateFrom,
      dateTo: debouncedFilters.dateTo,
      contactSearch: debouncedFilters.contactSearch,
    }),
    [debouncedFilters, page, pageSize],
  );

  const hasResultRef = useRef(false);

  const load = useCallback(
    async (forceSync = false) => {
      // Descarta respuestas desfasadas si cambian los filtros o se fuerza sincronización antes de responder.
      const version = ++requestVersion.current;
      setLoading(true);
      setError(null);
      try {
        const next = await service.read(forceSync ? { ...query, forceSync: true } : query);
        if (requestVersion.current === version) {
          hasResultRef.current = true;
          setResult(next);
          if (forceSync) {
            setMutationNotice("Mesa de ayuda sincronizada con SharePoint.");
          }
        }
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
    [query, service],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      requestVersion.current += 1;
    };
  }, [load, session?.representation?.rut]);

  // Escucha altas creadas desde el cajón rápido lateral para refrescar la bitácora sin recargar la página.
  useEffect(() => {
    const onUpdated = () => {
      void load();
    };
    window.addEventListener("lobbycontrol:helpdesk-updated", onUpdated);
    return () => window.removeEventListener("lobbycontrol:helpdesk-updated", onUpdated);
  }, [load]);

  const visibleTickets = useMemo(() => result?.tickets ?? [], [result?.tickets]);

  const departmentChartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const ticket of visibleTickets) {
      const key = ticket.department || "Sin dir.";
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return [...map.entries()].map(([label, value]) => ({ label, value }));
  }, [visibleTickets]);

  const monthlyChartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const ticket of visibleTickets) {
      const month = (ticket.occurredAt ?? "").slice(0, 7) || "Sin fecha";
      map.set(month, (map.get(month) ?? 0) + 1);
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, value]) => ({ label, value }));
  }, [visibleTickets]);

  const filteredCategories = useMemo(() => {
    const list = result?.categories ?? [];
    const term = filters.catalogSearch.trim().toLowerCase();
    if (!term) return list;
    return list.filter((cat) =>
      `${cat.name} ${cat.description ?? ""}`.toLowerCase().includes(term),
    );
  }, [filters.catalogSearch, result?.categories]);

  const filteredDepartments = useMemo(() => {
    const list = result?.departments ?? [];
    const term = filters.catalogSearch.trim().toLowerCase();
    if (!term) return list;
    return list.filter((dept) =>
      `${dept.acronym} ${dept.name} ${dept.description ?? ""}`.toLowerCase().includes(term),
    );
  }, [filters.catalogSearch, result?.departments]);

  const tabs = useMemo<ReadonlyArray<EditorialTabItem<HelpdeskTab>>>(
    () => [
      { id: "bitacora", label: "Bitácora", count: result?.total },
      { id: "directorio", label: "Directorio", count: result?.contacts.length },
      { id: "categorias", label: "Categorías", count: result?.categories.length },
      { id: "direcciones", label: "Direcciones", count: result?.departments.length },
    ],
    [result],
  );

  const bitacoraMetrics = useMemo<ReadonlyArray<EditorialMetricItem>>(() => {
    if (!result || tab !== "bitacora") return [];
    const resolutionPct = Math.round(
      (result.summary.resolvedTickets / Math.max(result.summary.totalTickets, 1)) * 100,
    );
    return [
      {
        id: "currentMonth",
        label: "Atenciones del Mes",
        value: result.summary.currentMonthTickets,
        subtitle: `${result.summary.totalTickets} históricas`,
        tone: "neutral",
      },
      {
        id: "resolutionRate",
        label: "Tasa Resolución %",
        value: `${resolutionPct}%`,
        subtitle: `${result.summary.resolvedTickets} resueltas`,
        tone: "success",
      },
      {
        id: "topDepartment",
        label: "Mayor Demanda",
        value: result.summary.topDepartment ?? "—",
        subtitle: `${result.summary.totalContacts} contactos`,
        tone: "info",
      },
      {
        id: "pendingTickets",
        label: "En Seguimiento",
        value: result.summary.pendingTickets,
        subtitle: "Pendientes de cierre",
        tone: result.summary.pendingTickets > 0 ? "warning" : "neutral",
      },
    ];
  }, [result, tab]);

  const categoryOptions = useMemo(
    () => (result?.categories ?? []).map((cat) => ({ value: cat.name, label: cat.name })),
    [result?.categories],
  );

  const departmentOptions = useMemo(
    () =>
      (result?.departments ?? []).map((dept) => ({
        value: dept.acronym,
        label: `${dept.acronym} — ${dept.name}`,
      })),
    [result?.departments],
  );

  const bitacoraTokens = useMemo<ReadonlyArray<FilterTokenDef>>(
    () => [
      {
        id: "channel",
        label: "Canal",
        kind: "select",
        value: filters.channel,
        options: CHANNEL_OPTIONS,
        onChange: (next) => setFilter("channel", next),
        onClear: () => setFilter("channel", ""),
      },
      {
        id: "category",
        label: "Materia",
        kind: "select",
        value: filters.category,
        options: categoryOptions,
        onChange: (next) => setFilter("category", next),
        onClear: () => setFilter("category", ""),
      },
      {
        id: "department",
        label: "Dirección",
        kind: "select",
        value: filters.department,
        options: departmentOptions,
        onChange: (next) => setFilter("department", next),
        onClear: () => setFilter("department", ""),
      },
      {
        id: "status",
        label: "Estado",
        kind: "select",
        value: filters.status,
        options: STATUS_OPTIONS,
        onChange: (next) => setFilter("status", next),
        onClear: () => setFilter("status", ""),
      },
      {
        id: "dateFrom",
        label: "Fecha Desde",
        kind: "date",
        value: filters.dateFrom,
        maxDate: filters.dateTo || undefined,
        onChange: (next) => {
          if (next && filters.dateTo && next > filters.dateTo) return;
          setFilter("dateFrom", next);
        },
        onClear: () => setFilter("dateFrom", ""),
      },
      {
        id: "dateTo",
        label: "Fecha Hasta",
        kind: "date",
        value: filters.dateTo,
        minDate: filters.dateFrom || undefined,
        onChange: (next) => {
          if (next && filters.dateFrom && next < filters.dateFrom) return;
          setFilter("dateTo", next);
        },
        onClear: () => setFilter("dateTo", ""),
      },
    ],
    [categoryOptions, departmentOptions, filters, setFilter],
  );

  const directorioTokens = useMemo<ReadonlyArray<FilterTokenDef>>(
    () => [
      {
        id: "contactDept",
        label: "Dirección",
        activeLabel: false,
        kind: "select",
        value: filters.department,
        options: departmentOptions,
        onChange: (next) => setFilter("department", next),
        onClear: () => setFilter("department", ""),
      },
    ],
    [departmentOptions, filters.department, setFilter],
  );

  const resetNotice = () => {
    setMutationError(null);
    setMutationNotice(null);
    setLastArtifactId(null);
  };

  const openNewEntryModal = () => {
    resetNotice();
    setEntryForm({
      ...emptyEntryForm,
      occurredAt: nowLocalDateTime(),
      lobbyFolio: initialFolioSeed,
      category: result?.categories[0]?.name ?? "Incidencias técnicas",
    });
    setEntryModalOpen(true);
  };

  const openEditEntryModal = useCallback((ticket: HelpdeskTicket) => {
    resetNotice();
    setEntryForm({
      id: ticket.id,
      expectedEtag: ticket.etag,
      occurredAt: ticket.occurredAt ?? "",
      channel: ticket.channel,
      requesterName: ticket.requesterName,
      department: ticket.department ?? "",
      email: ticket.email ?? "",
      phone: ticket.phone ?? "",
      category: ticket.category,
      lobbyFolio: ticket.lobbyFolio ?? "",
      reason: ticket.reason,
      solution: ticket.solution ?? "",
      status: ticket.status,
      represented: ticket.represented ?? "",
      contactId: "",
    });
    setEntryModalOpen(true);
  }, []);

  const submitEntryForm = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    resetNotice();
    try {
      const payload = {
        occurredAt: entryForm.occurredAt.trim(),
        channel: entryForm.channel,
        requesterName: entryForm.requesterName.trim(),
        department: entryForm.department.trim() || null,
        email: entryForm.email.trim() || null,
        phone: entryForm.phone.trim() || null,
        category: entryForm.category,
        lobbyFolio: entryForm.lobbyFolio.trim() || null,
        reason: entryForm.reason.trim(),
        solution: entryForm.solution.trim() || null,
        status: entryForm.status,
        represented: entryForm.represented.trim() || null,
        contactId: entryForm.contactId.trim() || null,
      };
      if (entryForm.id && entryForm.expectedEtag) {
        await service.updateEntry({
          ...payload,
          id: entryForm.id,
          expectedEtag: entryForm.expectedEtag,
        });
        setMutationNotice("Asistencia actualizada correctamente.");
      } else {
        await service.createEntry(payload);
        setMutationNotice("Asistencia registrada correctamente.");
      }
      setEntryModalOpen(false);
      await load();
    } catch (caught) {
      setMutationError(failure(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEntry = useCallback(
    async (ticket: HelpdeskTicket) => {
      setSubmitting(true);
      resetNotice();
      try {
        await service.deleteEntry({ id: ticket.id, expectedEtag: ticket.etag });
        setMutationNotice(`Asistencia ${ticket.code} eliminada.`);
        await load();
      } catch (caught) {
        setMutationError(failure(caught));
      } finally {
        setSubmitting(false);
      }
    },
    [load, service],
  );

  const handleOpenEmailDraft = useCallback(
    async (ticket: HelpdeskTicket) => {
      setSubmitting(true);
      resetNotice();
      try {
        const draftRes = await service.openEmailDraft({
          to: ticket.email ?? "soporte@maipu.cl",
          subject: `Asistencia ${ticket.code} — ${ticket.category}`,
          ticketCode: ticket.code,
          requesterName: ticket.requesterName,
          category: ticket.category,
          status: ticket.status,
          reason: ticket.reason,
          solution: ticket.solution,
        });
        setMutationNotice(`Borrador de correo preparado (${draftRes.fileName}).`);
        setLastArtifactId(draftRes.artifactId);
      } catch (caught) {
        setMutationError(failure(caught));
      } finally {
        setSubmitting(false);
      }
    },
    [service],
  );

  const handleExportTicketsExcel = () => {
    if (visibleTickets.length === 0) return;
    const ticketsSnapshot = visibleTickets;
    const activeSummary = describeActiveFilterTokens(bitacoraTokens, [
      ["Búsqueda", filters.ticketSearch],
    ]);

    openExport({
      format: "excel",
      moduleTitle: "Bitácora de Mesa de Ayuda",
      itemLabel: "asistencias",
      totalCount: ticketsSnapshot.length,
      currentPageCount: ticketsSnapshot.length,
      activeFiltersSummary: activeSummary,
      defaultFileName: "bitacora_asistencias.xlsx",
      onRevealArtifact: (artifactId) => service.revealArtifact(artifactId),
      execute: async ({ selection, updateProgress }) => {
        updateProgress(15, "Seleccionando ubicación de guardado...");
        const target = await service.selectSaveTarget({
          purpose: "excel-report",
          defaultName: "bitacora_asistencias.xlsx",
        });
        if (target.cancelled || !target.grantId) {
          return {
            fileName: "bitacora_asistencias.xlsx",
            artifactId: null,
            exportedCount: 0,
            cancelled: true,
          };
        }
        const exportedTickets = ticketsSnapshot.slice(0, selection.maxRows);
        updateProgress(65, `Generando planilla Excel (${exportedTickets.length} registros)...`);
        const generated = await service.generateExcel({
          grantId: target.grantId,
          sheetName: "Bitacora",
          rows: exportedTickets.map((ticket) => ({
            Codigo: ticket.code,
            Fecha: ticket.occurredAt ?? "",
            Canal: ticket.channel,
            Solicitante: ticket.requesterName,
            Direccion: ticket.department ?? "",
            Correo: ticket.email ?? "",
            Categoria: ticket.category,
            Estado: ticket.status,
            Motivo: ticket.reason,
          })),
        });
        return {
          fileName: target.fileName ?? "bitacora_asistencias.xlsx",
          artifactId: generated.artifactId,
          exportedCount: exportedTickets.length,
        };
      },
    });
  };

  const handleExportTicketsPdf = () => {
    if (visibleTickets.length === 0) return;
    const ticketsSnapshot = visibleTickets;
    const activeSummary = describeActiveFilterTokens(bitacoraTokens, [
      ["Búsqueda", filters.ticketSearch],
    ]);

    openExport({
      format: "pdf",
      moduleTitle: "Bitácora de Mesa de Ayuda",
      itemLabel: "asistencias",
      totalCount: ticketsSnapshot.length,
      currentPageCount: ticketsSnapshot.length,
      activeFiltersSummary: activeSummary,
      defaultFileName: "reporte_mesa_ayuda.pdf",
      onRevealArtifact: (artifactId) => service.revealArtifact(artifactId),
      execute: async ({ selection, updateProgress }) => {
        updateProgress(15, "Seleccionando ubicación de guardado...");
        const target = await service.selectSaveTarget({
          purpose: "pdf-report",
          defaultName: "reporte_mesa_ayuda.pdf",
        });
        if (target.cancelled || !target.grantId) {
          return {
            fileName: "reporte_mesa_ayuda.pdf",
            artifactId: null,
            exportedCount: 0,
            cancelled: true,
          };
        }
        const exportedTickets = ticketsSnapshot.slice(0, selection.maxRows);
        updateProgress(65, `Generando documento PDF (${exportedTickets.length} registros)...`);
        const generated = await service.generatePdf({
          targetMode: "single-file",
          grantId: target.grantId,
          documentModel: sanitizePdfDocumentModel({
            title: "Reporte de Bitácora — Mesa de Ayuda Ley del Lobby",
            subtitle: "Bitácora de asistencias",
            reportCode: null,
            generatedAt: new Date().toISOString().slice(0, 10),
            summary: [
              { label: "Registros exportados", value: String(exportedTickets.length) },
              { label: "Total asistencias", value: String(result?.summary.totalTickets ?? 0) },
              { label: "Resueltas", value: String(result?.summary.resolvedTickets ?? 0) },
              { label: "Filtros activos", value: activeSummary },
            ],
            sections: [
              {
                heading: "Asistencias registradas",
                columns: [
                  "Código",
                  "Fecha / Canal",
                  "Solicitante",
                  "Materia / Folio",
                  "Motivo",
                  "Estado",
                ],
                rows: exportedTickets.map((ticket) => [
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
          }),
        });
        return {
          fileName: target.fileName ?? "reporte_mesa_ayuda.pdf",
          artifactId: generated.artifactId,
          exportedCount: exportedTickets.length,
        };
      },
    });
  };

  const submitContactForm = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    resetNotice();
    try {
      const payload = {
        name: contactForm.name.trim(),
        department: contactForm.department.trim() || null,
        email: contactForm.email.trim() || null,
        phone: contactForm.phone.trim() || null,
        notes: contactForm.notes.trim() || null,
      };
      if (contactForm.id && contactForm.expectedEtag) {
        await service.updateContact({
          ...payload,
          id: contactForm.id,
          expectedEtag: contactForm.expectedEtag,
        });
        setMutationNotice("Contacto actualizado correctamente.");
      } else {
        await service.createContact(payload);
        setMutationNotice("Contacto creado correctamente.");
      }
      setContactModalOpen(false);
      await load();
    } catch (caught) {
      setMutationError(failure(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteContact = useCallback(
    async (contact: HelpdeskContact) => {
      setSubmitting(true);
      resetNotice();
      try {
        await service.deleteContact({ id: contact.id, expectedEtag: contact.etag });
        setMutationNotice(`Contacto ${contact.name} eliminado.`);
        await load();
      } catch (caught) {
        setMutationError(failure(caught));
      } finally {
        setSubmitting(false);
      }
    },
    [load, service],
  );

  const submitMergeForm = async (event: FormEvent) => {
    event.preventDefault();
    const source = result?.contacts.find((c) => c.id === mergeSourceId);
    const target = result?.contacts.find((c) => c.id === mergeTargetId);
    if (!source || !target) return;
    setSubmitting(true);
    resetNotice();
    try {
      await service.mergeContacts({
        sourceIds: [source.id],
        targetId: target.id,
        expectedEtag: target.etag,
      });
      setMutationNotice(`Contactos fusionados hacia ${target.name}.`);
      setMergeModalOpen(false);
      await load();
    } catch (caught) {
      setMutationError(failure(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const submitCategoryForm = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    resetNotice();
    try {
      const payload = {
        name: categoryForm.name.trim(),
        description: categoryForm.description.trim() || null,
      };
      if (categoryForm.id && categoryForm.expectedEtag) {
        await service.updateCategory({
          ...payload,
          id: categoryForm.id,
          expectedEtag: categoryForm.expectedEtag,
        });
        setMutationNotice("Categoría actualizada correctamente.");
      } else {
        await service.createCategory(payload);
        setMutationNotice("Categoría creada correctamente.");
      }
      setCategoryModalOpen(false);
      await load();
    } catch (caught) {
      setMutationError(failure(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteCategory = useCallback(
    async (category: HelpdeskCatalogItem) => {
      setSubmitting(true);
      resetNotice();
      try {
        await service.deleteCategory({ id: category.id, expectedEtag: category.etag });
        setMutationNotice(`Categoría ${category.name} eliminada.`);
        await load();
      } catch (caught) {
        setMutationError(failure(caught));
      } finally {
        setSubmitting(false);
      }
    },
    [load, service],
  );

  const handleMoveCategory = useCallback(
    async (index: number, direction: -1 | 1) => {
      if (!result) return;
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= result.categories.length) return;
      const ids = result.categories.map((item) => item.id);
      const a = ids[index];
      const b = ids[targetIndex];
      if (!a || !b) return;
      ids[index] = b;
      ids[targetIndex] = a;
      setSubmitting(true);
      resetNotice();
      try {
        await service.reorderCategories({ ids, expectedEtag: result.categoriesOrderEtag });
        setMutationNotice("Orden de categorías actualizado.");
        await load();
      } catch (caught) {
        setMutationError(failure(caught));
      } finally {
        setSubmitting(false);
      }
    },
    [load, result, service],
  );

  const submitDepartmentForm = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    resetNotice();
    try {
      const payload = {
        acronym: departmentForm.acronym.trim(),
        name: departmentForm.name.trim(),
        description: null,
      };
      if (departmentForm.id && departmentForm.expectedEtag) {
        await service.updateDepartment({
          ...payload,
          id: departmentForm.id,
          expectedEtag: departmentForm.expectedEtag,
        });
        setMutationNotice("Dirección actualizada correctamente.");
      } else {
        await service.createDepartment(payload);
        setMutationNotice("Dirección creada correctamente.");
      }
      setDepartmentModalOpen(false);
      await load();
    } catch (caught) {
      setMutationError(failure(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteDepartment = useCallback(
    async (department: HelpdeskDepartment) => {
      setSubmitting(true);
      resetNotice();
      try {
        await service.deleteDepartment({ id: department.id, expectedEtag: department.etag });
        setMutationNotice(`Dirección ${department.acronym} eliminada.`);
        await load();
      } catch (caught) {
        setMutationError(failure(caught));
      } finally {
        setSubmitting(false);
      }
    },
    [load, service],
  );

  const handleMoveDepartment = useCallback(
    async (index: number, direction: -1 | 1) => {
      if (!result) return;
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= result.departments.length) return;
      const ids = result.departments.map((item) => item.id);
      const a = ids[index];
      const b = ids[targetIndex];
      if (!a || !b) return;
      ids[index] = b;
      ids[targetIndex] = a;
      setSubmitting(true);
      resetNotice();
      try {
        await service.reorderDepartments({ ids, expectedEtag: result.departmentsOrderEtag });
        setMutationNotice("Orden de direcciones actualizado.");
        await load();
      } catch (caught) {
        setMutationError(failure(caught));
      } finally {
        setSubmitting(false);
      }
    },
    [load, result, service],
  );

  const ticketColumns = useMemo<ReadonlyArray<EditorialColumnDef<HelpdeskTicket>>>(
    () => [
      {
        id: "code",
        header: "Código",
        mono: true,
        widthClass: "w-32",
        renderCell: (row) => (
          <button
            className="text-left font-mono font-bold text-primary hover:underline focus-visible:underline focus-visible:outline-none"
            onClick={(event) => {
              event.stopPropagation();
              detailTrigger.current = event.currentTarget;
              setSelected(row);
            }}
            type="button"
          >
            {row.code}
          </button>
        ),
      },
      {
        id: "occurredAt",
        header: "Fecha / Canal",
        mono: true,
        widthClass: "w-28",
        renderCell: (row) => (
          <div className="space-y-1">
            <div className="truncate">{formatShortDate(row.occurredAt)}</div>
            <div className="truncate capitalize text-muted-foreground">{row.channel}</div>
          </div>
        ),
      },
      {
        id: "requester",
        header: "Solicitante / Dirección",
        renderCell: (row) => (
          <div className="min-w-0 space-y-1">
            <div className="truncate font-medium text-foreground">{row.requesterName}</div>
            <div className="truncate text-muted-foreground">{row.department ?? "—"}</div>
          </div>
        ),
      },
      {
        id: "category",
        header: "Materia / Folio",
        renderCell: (row) => (
          <div className="min-w-0 space-y-1">
            <div className="truncate text-foreground">{row.category}</div>
            <CopyableFolio className="font-normal text-muted-foreground" folio={row.lobbyFolio} />
          </div>
        ),
      },
      {
        id: "status",
        header: "Estado",
        widthClass: "w-28",
        renderCell: (row) => (
          <StatusIndicator
            label={row.status}
            tone={row.status.toLowerCase().includes("resuel") ? "success" : "warning"}
          />
        ),
      },
      {
        id: "actions",
        header: "Acciones",
        align: "right",
        widthClass: "w-24",
        renderCell: (row) => (
          <div className="inline-flex items-center gap-1">
            <button
              aria-label={`Editar asistencia ${row.code}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={(event) => {
                event.stopPropagation();
                openEditEntryModal(row);
              }}
              title="Editar"
              type="button"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
            </button>
            <button
              aria-label={`Borrador correo ${row.code}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-primary"
              onClick={(event) => {
                event.stopPropagation();
                void handleOpenEmailDraft(row);
              }}
              title="Generar .eml"
              type="button"
            >
              <Mail aria-hidden="true" className="size-3.5" />
            </button>
            <button
              aria-label={`Eliminar asistencia ${row.code}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-danger"
              onClick={(event) => {
                event.stopPropagation();
                void handleDeleteEntry(row);
              }}
              title="Eliminar"
              type="button"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ),
      },
    ],
    [handleDeleteEntry, handleOpenEmailDraft, openEditEntryModal],
  );

  const contactColumns = useMemo<ReadonlyArray<EditorialColumnDef<HelpdeskContact>>>(
    () => [
      {
        id: "name",
        header: "Nombre",
        renderCell: (row) => <span className="font-medium text-foreground">{row.name}</span>,
      },
      {
        id: "department",
        header: "Dirección",
        renderCell: (row) => <span>{row.department ?? "—"}</span>,
      },
      {
        id: "contact",
        header: "Correo / Teléfono",
        renderCell: (row) => (
          <div>
            <div>{row.email ?? "—"}</div>
            <div className="font-mono text-muted-foreground">{row.phone ?? "—"}</div>
          </div>
        ),
      },
      {
        id: "totalTickets",
        header: "Atenciones",
        mono: true,
        align: "right",
        renderCell: (row) => <span>{row.totalTickets}</span>,
      },
      {
        id: "actions",
        header: "Acciones",
        align: "right",
        renderCell: (row) => (
          <div className="inline-flex items-center gap-2">
            <button
              aria-label={`Editar contacto ${row.name}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => {
                resetNotice();
                setContactForm({
                  id: row.id,
                  expectedEtag: row.etag,
                  name: row.name,
                  department: row.department ?? "",
                  email: row.email ?? "",
                  phone: row.phone ?? "",
                  notes: row.notes ?? "",
                });
                setContactModalOpen(true);
              }}
              type="button"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
            </button>
            <button
              aria-label={`Eliminar contacto ${row.name}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-danger"
              onClick={() => void handleDeleteContact(row)}
              type="button"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ),
      },
    ],
    [handleDeleteContact],
  );

  const categoryColumns: ReadonlyArray<EditorialColumnDef<HelpdeskCatalogItem>> = [
    {
      id: "order",
      header: "Orden",
      mono: true,
      renderCell: (row) => <span className="font-mono text-muted-foreground">#{row.order}</span>,
    },
    {
      id: "name",
      header: "Nombre",
      renderCell: (row) => <span className="font-medium text-foreground">{row.name}</span>,
    },
    {
      id: "description",
      header: "Descripción",
      renderCell: (row) => <span className="text-muted-foreground">{row.description ?? "—"}</span>,
    },
    {
      id: "actions",
      header: "Acciones",
      align: "right",
      renderCell: (row) => {
        const idx = (result?.categories ?? []).findIndex((c) => c.id === row.id);
        return (
          <CatalogRowActions
            canMoveDown={idx >= 0 && idx < (result?.categories.length ?? 0) - 1}
            canMoveUp={idx > 0}
            entityLabel={`categoría ${row.name}`}
            onDelete={() => void handleDeleteCategory(row)}
            onEdit={() => {
              resetNotice();
              setCategoryForm({
                id: row.id,
                expectedEtag: row.etag,
                name: row.name,
                description: row.description ?? "",
              });
              setCategoryModalOpen(true);
            }}
            onMoveDown={() => void handleMoveCategory(idx, 1)}
            onMoveUp={() => void handleMoveCategory(idx, -1)}
          />
        );
      },
    },
  ];

  const departmentColumns: ReadonlyArray<EditorialColumnDef<HelpdeskDepartment>> = [
    {
      id: "order",
      header: "Orden",
      mono: true,
      renderCell: (row) => <span className="font-mono text-muted-foreground">#{row.order}</span>,
    },
    {
      id: "acronym",
      header: "Sigla",
      mono: true,
      renderCell: (row) => (
        <span className="font-mono font-bold text-foreground">{row.acronym}</span>
      ),
    },
    {
      id: "name",
      header: "Nombre oficial",
      renderCell: (row) => <span className="text-foreground">{row.name}</span>,
    },
    {
      id: "actions",
      header: "Acciones",
      align: "right",
      renderCell: (row) => {
        const idx = (result?.departments ?? []).findIndex((d) => d.id === row.id);
        return (
          <CatalogRowActions
            canMoveDown={idx >= 0 && idx < (result?.departments.length ?? 0) - 1}
            canMoveUp={idx > 0}
            entityLabel={`dirección ${row.acronym}`}
            onDelete={() => void handleDeleteDepartment(row)}
            onEdit={() => {
              resetNotice();
              setDepartmentForm({
                id: row.id,
                expectedEtag: row.etag,
                acronym: row.acronym,
                name: row.name,
              });
              setDepartmentModalOpen(true);
            }}
            onMoveDown={() => void handleMoveDepartment(idx, 1)}
            onMoveUp={() => void handleMoveDepartment(idx, -1)}
          />
        );
      },
    },
  ];

  const ticketInspectorNav = useInspectorNavigation(
    visibleTickets,
    selected,
    setSelected,
    useCallback((item: HelpdeskTicket) => item.id, []),
  );

  const isInitialLoading = loading && result === null;
  const showDelayedLoading = useDelayedLoading(loading, 140);

  return (
    <UniversalPageLayout
      activeTab={tab}
      loading={showDelayedLoading}
      metrics={bitacoraMetrics}
      metricsLoading={isInitialLoading && tab === "bitacora"}
      onTabChange={setTab}
      tabs={tabs}
      title="Asistencia Técnica (Helpdesk)"
      filterBar={
        tab === "bitacora" ? (
          <UniversalFilterBar
            countLabel="asistencias"
            exportDisabled={submitting || exportingTickets || visibleTickets.length === 0}
            onClearAll={clearAll}
            onExportExcel={handleExportTicketsExcel}
            onExportPdf={handleExportTicketsPdf}
            onSearchChange={(val) => setFilter("ticketSearch", val)}
            searchPlaceholder="Buscar asistencia..."
            searchValue={filters.ticketSearch}
            tokens={bitacoraTokens}
            totalCount={result ? result.total : null}
            extraActions={
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={openNewEntryModal} size="sm" variant="primary">
                  <Plus aria-hidden="true" className="mr-1 size-3.5" />
                  Nueva asistencia
                </Button>
                <button
                  className="inline-flex items-center gap-1 underline hover:text-primary"
                  disabled={loading || submitting}
                  onClick={() => void load(true)}
                  type="button"
                >
                  <RefreshCw aria-hidden="true" className="size-3.5" />
                  <span>Sincronizar</span>
                </button>
              </div>
            }
          />
        ) : tab === "directorio" ? (
          <UniversalFilterBar
            countLabel="contactos"
            onClearAll={clearAll}
            onSearchChange={(val) => setFilter("contactSearch", val)}
            searchPlaceholder="Buscar contacto..."
            searchValue={filters.contactSearch}
            tokens={directorioTokens}
            totalCount={result ? result.contacts.length : null}
            extraActions={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  onClick={() => {
                    resetNotice();
                    setContactForm(emptyContactForm);
                    setContactModalOpen(true);
                  }}
                  size="sm"
                  variant="primary"
                >
                  <Plus aria-hidden="true" className="mr-1 size-3.5" />
                  Nuevo contacto
                </Button>
                <button
                  className="inline-flex items-center gap-1 underline hover:text-primary disabled:pointer-events-none disabled:opacity-40"
                  disabled={(result?.contacts.length ?? 0) < 2}
                  onClick={() => {
                    resetNotice();
                    const first = result?.contacts[0]?.id ?? "";
                    const second = result?.contacts[1]?.id ?? first;
                    setMergeSourceId(first);
                    setMergeTargetId(second);
                    setMergeModalOpen(true);
                  }}
                  type="button"
                >
                  <GitMerge aria-hidden="true" className="size-3.5" />
                  <span>Fusionar</span>
                </button>
              </div>
            }
          />
        ) : tab === "categorias" ? (
          <UniversalFilterBar
            countLabel="categorías"
            onClearAll={clearAll}
            onSearchChange={(val) => setFilter("catalogSearch", val)}
            searchPlaceholder="Filtrar categoría..."
            searchValue={filters.catalogSearch}
            tokens={[]}
            totalCount={filteredCategories.length}
            extraActions={
              <Button
                onClick={() => {
                  resetNotice();
                  setCategoryForm(emptyCategoryForm);
                  setCategoryModalOpen(true);
                }}
                size="sm"
                variant="primary"
              >
                <Plus aria-hidden="true" className="mr-1 size-3.5" />
                Nueva categoría
              </Button>
            }
          />
        ) : (
          <UniversalFilterBar
            countLabel="direcciones"
            onClearAll={clearAll}
            onSearchChange={(val) => setFilter("catalogSearch", val)}
            searchPlaceholder="Filtrar dirección..."
            searchValue={filters.catalogSearch}
            tokens={[]}
            totalCount={filteredDepartments.length}
            extraActions={
              <Button
                onClick={() => {
                  resetNotice();
                  setDepartmentForm(emptyDepartmentForm);
                  setDepartmentModalOpen(true);
                }}
                size="sm"
                variant="primary"
              >
                <Plus aria-hidden="true" className="mr-1 size-3.5" />
                Nueva dirección
              </Button>
            }
          />
        )
      }
    >
      <div className="space-y-4 pt-3">
        {mutationNotice ? (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-xs text-success-strong"
            role="status"
          >
            <span>{mutationNotice}</span>
            {lastArtifactId ? (
              <button
                className="font-mono font-semibold underline hover:opacity-80"
                onClick={() => void service.revealArtifact(lastArtifactId)}
                type="button"
              >
                Mostrar en carpeta
              </button>
            ) : null}
          </div>
        ) : null}

        {mutationError ? (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger-strong"
            role="alert"
          >
            <span>
              {mutationError.code === "PUBLICATION_CONFLICT"
                ? `Conflicto de concurrencia detectado: ${mutationError.message}`
                : mutationError.message}
            </span>
            <button className="font-mono underline" onClick={() => void load(true)} type="button">
              Recargar datos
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
            title="Mesa de ayuda no disponible"
          />
        ) : tab === "bitacora" ? (
          visibleTickets.length === 0 ? (
            <EmptyState
              description="No hay asistencias coincidentes con los filtros activos."
              title="Bitácora sin resultados"
            />
          ) : (
            <div
              className={
                loading
                  ? "space-y-4 opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
                  : "lc-view-enter space-y-4"
              }
            >
              <UniversalSplitLayout
                ratio="6-6"
                left={
                  <AccessibleBarChart
                    data={departmentChartData}
                    summary="Volumen de atenciones registradas por dirección municipal."
                    title="Demanda por Dirección"
                  />
                }
                right={
                  <AccessibleBarChart
                    data={monthlyChartData}
                    summary="Distribución mensual de consultas atendidas en el alcance."
                    title="Evolución de Consultas"
                  />
                }
              />
              <UniversalMasterDetail
                inspector={
                  <UniversalInspectorLayout
                    ariaLabel={selected?.code ?? "Detalle de asistencia"}
                    footer={
                      selected ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            onClick={() => openEditEntryModal(selected)}
                            size="sm"
                            variant="secondary"
                          >
                            <Pencil aria-hidden="true" className="mr-1.5 size-3.5" />
                            Editar
                          </Button>
                          <Button
                            onClick={() => void handleOpenEmailDraft(selected)}
                            size="sm"
                            variant="secondary"
                          >
                            <Mail aria-hidden="true" className="mr-1.5 size-3.5" />
                            Correo
                          </Button>
                        </div>
                      ) : undefined
                    }
                    hasNext={ticketInspectorNav.hasNext}
                    hasPrevious={ticketInspectorNav.hasPrevious}
                    headerBadge={
                      selected ? (
                        <StatusIndicator
                          label={selected.status}
                          tone={
                            selected.status.toLowerCase().includes("resuel") ? "success" : "warning"
                          }
                        />
                      ) : undefined
                    }
                    onNext={ticketInspectorNav.onNext}
                    onOpenChange={(open) => {
                      if (!open) setSelected(null);
                    }}
                    onPrevious={ticketInspectorNav.onPrevious}
                    open={selected !== null}
                    positionLabel={ticketInspectorNav.positionLabel}
                    returnFocusRef={detailTrigger}
                    subtitle={
                      selected
                        ? `${formatShortDate(selected.occurredAt)} · ${selected.channel}`
                        : undefined
                    }
                    title={selected?.code ?? "Detalle de asistencia"}
                  >
                    {selected ? (
                      <dl className="grid grid-cols-1 gap-3 text-xs">
                        <div>
                          <dt className="font-mono uppercase text-muted-foreground">Solicitante</dt>
                          <dd className="mt-1 font-medium text-foreground">
                            {selected.requesterName}
                          </dd>
                          <dd className="text-muted-foreground">
                            {selected.department ?? "Sin dirección"}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-mono uppercase text-muted-foreground">Contacto</dt>
                          <dd className="mt-1 text-foreground">{selected.email ?? "Sin correo"}</dd>
                          <dd className="text-muted-foreground">
                            {selected.phone ?? "Sin teléfono"}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-mono uppercase text-muted-foreground">
                            Categoría y Folio
                          </dt>
                          <dd className="mt-1 text-foreground">{selected.category}</dd>
                          <dd className="mt-0.5 font-mono text-muted-foreground">
                            <CopyableFolio
                              className="font-normal text-muted-foreground"
                              folio={selected.lobbyFolio}
                              showIdleIcon
                            />
                          </dd>
                        </div>
                        <div>
                          <dt className="font-mono uppercase text-muted-foreground">
                            Motivo de consulta
                          </dt>
                          <dd className="mt-1 rounded border border-border bg-muted/30 p-3 text-foreground">
                            {selected.reason}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-mono uppercase text-muted-foreground">
                            Solución entregada
                          </dt>
                          <dd className="mt-1 rounded border border-border bg-muted/30 p-3 text-foreground">
                            {selected.solution ?? "Sin registro"}
                          </dd>
                        </div>
                      </dl>
                    ) : null}
                  </UniversalInspectorLayout>
                }
              >
                <UniversalTableLayout
                  columns={ticketColumns}
                  emptyMessage="Sin asistencias registradas."
                  getRowKey={(row) => row.id}
                  onPageChange={setPage}
                  onRowClick={setSelected}
                  page={page}
                  pageSize={pageSize}
                  rows={visibleTickets}
                  selectedRowKey={selected?.id ?? null}
                  totalItems={result?.total ?? visibleTickets.length}
                />
              </UniversalMasterDetail>
            </div>
          )
        ) : tab === "directorio" ? (
          <UniversalTableLayout
            columns={contactColumns}
            emptyMessage="Sin contactos registrados."
            getRowKey={(row) => row.id}
            rows={result?.contacts ?? []}
          />
        ) : tab === "categorias" ? (
          <UniversalTableLayout
            columns={categoryColumns}
            emptyMessage="Sin categorías registradas."
            getRowKey={(row) => row.id}
            rows={filteredCategories}
          />
        ) : (
          <UniversalTableLayout
            columns={departmentColumns}
            emptyMessage="Sin direcciones registradas."
            getRowKey={(row) => row.id}
            rows={filteredDepartments}
          />
        )}
      </div>

      <HelpdeskModals
        categories={result?.categories ?? []}
        categoryForm={categoryForm}
        categoryModalOpen={categoryModalOpen}
        contactForm={contactForm}
        contactModalOpen={contactModalOpen}
        contacts={result?.contacts ?? []}
        departmentForm={departmentForm}
        departmentModalOpen={departmentModalOpen}
        departments={result?.departments ?? []}
        entryForm={entryForm}
        entryModalOpen={entryModalOpen}
        mergeModalOpen={mergeModalOpen}
        mergeSourceId={mergeSourceId}
        mergeTargetId={mergeTargetId}
        mutationErrorText={
          mutationError
            ? mutationError.code === "PUBLICATION_CONFLICT"
              ? `Conflicto de concurrencia detectado: ${mutationError.message}`
              : mutationError.message
            : null
        }
        onCategoryFormChange={setCategoryForm}
        onCategoryModalChange={setCategoryModalOpen}
        onContactFormChange={setContactForm}
        onContactModalChange={setContactModalOpen}
        onDepartmentFormChange={setDepartmentForm}
        onDepartmentModalChange={setDepartmentModalOpen}
        onEntryFormChange={setEntryForm}
        onEntryModalChange={setEntryModalOpen}
        onMergeModalChange={setMergeModalOpen}
        onMergeSourceChange={setMergeSourceId}
        onMergeTargetChange={setMergeTargetId}
        onSubmitCategory={(e) => void submitCategoryForm(e)}
        onSubmitContact={(e) => void submitContactForm(e)}
        onSubmitDepartment={(e) => void submitDepartmentForm(e)}
        onSubmitEntry={(e) => void submitEntryForm(e)}
        onSubmitMerge={(e) => void submitMergeForm(e)}
        submitting={submitting}
      />
      {exportModal}
    </UniversalPageLayout>
  );
}
