import { ApplicationError, HelpdeskApplicationService } from "@lobbycontrol/application";
import type {
  HelpdeskCatalogItem,
  HelpdeskContact,
  HelpdeskDepartment,
  HelpdeskReadInput,
  HelpdeskReadResult,
  HelpdeskTicket,
} from "@lobbycontrol/contracts";
import {
  Button,
  ErrorState,
  TableSkeleton,
  UniversalFilterBar,
  UniversalPageLayout,
  type EditorialMetricItem,
  type EditorialTabItem,
  type FilterTokenDef,
} from "@lobbycontrol/ui";
import { GitMerge, Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useSession } from "../session/SessionContext";
import { collectFilteredRows, describeActiveFilterTokens } from "../shared/export-helpers";
import { formatLocalDateTime } from "../shared/status-semantics";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { usePagination } from "../shared/use-pagination";
import { useQueryFilters } from "../shared/use-query-filters";
import { useTableExport } from "../shared/use-table-export";
import { buildNormalizedEmailDraftInput } from "./email-draft";
import {
  EMPTY_HELPDESK_FILTERS,
  HELPDESK_CHANNEL_OPTIONS,
  HELPDESK_STATUS_OPTIONS,
  buildHelpdeskAnalyticsSeries,
  buildTicketExcelRows,
  buildTicketPdfModel,
  defaultHelpdeskService,
  emptyCategoryForm,
  emptyContactForm,
  emptyDepartmentForm,
  emptyEntryForm,
  helpdeskFailure,
  swapAdjacentIds,
  type HelpdeskFilterState,
  type HelpdeskTab,
} from "./helpdesk-helpers";
import { HelpdeskBitacoraTab } from "./HelpdeskBitacoraTab";
import { HelpdeskCategoriesTab, HelpdeskDepartmentsTab } from "./HelpdeskCatalogTabs";
import { HelpdeskDirectoryTab } from "./HelpdeskDirectoryTab";
import {
  HelpdeskModals,
  type CategoryFormState,
  type ContactFormState,
  type DepartmentFormState,
  type EntryFormState,
  type HelpdeskConfirmModalState,
} from "./HelpdeskModals";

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
  const service = useMemo(() => suppliedService ?? defaultHelpdeskService(), [suppliedService]);
  const {
    exporting: exportingTickets,
    exportModal,
    openExcelExport,
    openPdfExport,
  } = useTableExport(service);
  const [tab, setTab] = useState<HelpdeskTab>("bitacora");
  const { page, pageSize, resetPage, setPage } = usePagination(10);

  const initialFolioSeed = searchParams.get("folio") ?? "";
  const [seedFilters] = useState<Partial<HelpdeskFilterState>>(() =>
    initialFolioSeed ? { ticketSearch: initialFolioSeed } : {},
  );

  const { debouncedFilters, filters, patchFilters, setFilter } =
    useQueryFilters<HelpdeskFilterState>({
      initialFilters: EMPTY_HELPDESK_FILTERS,
      seedFilters,
      debounceKeys: ["ticketSearch", "contactSearch"],
      onFiltersResetPage: resetPage,
    });

  const [result, setResult] = useState<HelpdeskReadResult | null>(null);
  const [selected, setSelected] = useState<HelpdeskTicket | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<HelpdeskConfirmModalState | null>(null);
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
  const chartVersionRef = useRef(0);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const hasResultRef = useRef(false);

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
          setSelected((prev) =>
            prev && next.tickets.some((ticket) => ticket.id === prev.id) ? prev : null,
          );
          if (forceSync) setMutationNotice("Mesa de ayuda sincronizada con SharePoint.");
        }
      } catch (caught) {
        if (requestVersion.current === version) {
          if (forceSync && hasResultRef.current) {
            setMutationError(helpdeskFailure(caught));
          } else {
            hasResultRef.current = false;
            setResult(null);
            setSelected(null);
            setError(helpdeskFailure(caught));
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
      if (!active) return;
      setSelected(null);
      void load();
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
  const [chartTickets, setChartTickets] = useState<readonly HelpdeskTicket[] | null>(null);

  const ticketChartQuery = useMemo<HelpdeskReadInput>(
    () => ({
      page: 1,
      limit: 100,
      ticketSearch: debouncedFilters.ticketSearch,
      channel: debouncedFilters.channel,
      category: debouncedFilters.category,
      department: debouncedFilters.department,
      status: debouncedFilters.status,
      dateFrom: debouncedFilters.dateFrom,
      dateTo: debouncedFilters.dateTo,
      contactSearch: "",
    }),
    [
      debouncedFilters.category,
      debouncedFilters.channel,
      debouncedFilters.dateFrom,
      debouncedFilters.dateTo,
      debouncedFilters.department,
      debouncedFilters.status,
      debouncedFilters.ticketSearch,
    ],
  );

  useEffect(() => {
    const total = result?.total ?? 0;
    if (!result || total <= visibleTickets.length) {
      chartVersionRef.current += 1;
      const resetTimer = window.setTimeout(() => setChartTickets(null), 0);
      return () => window.clearTimeout(resetTimer);
    }
    const version = ++chartVersionRef.current;
    let active = true;
    void collectFilteredRows({
      currentItems: page === 1 ? visibleTickets : [],
      currentPage: page === 1 ? 1 : 0,
      total,
      maxRows: 1_000,
      fetchPage: async (pageNum, limit) =>
        (await service.read({ ...ticketChartQuery, page: pageNum, limit })).tickets,
    })
      .then((collected) => {
        if (active && chartVersionRef.current === version) setChartTickets(collected.items);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      chartVersionRef.current += 1;
    };
  }, [page, result, service, ticketChartQuery, visibleTickets]);

  const analyticsSeries = useMemo(
    () => buildHelpdeskAnalyticsSeries(chartTickets ?? visibleTickets),
    [chartTickets, visibleTickets],
  );

  const filteredCategories = useMemo(() => {
    const list = result?.categories ?? [];
    const term = filters.catalogSearch.trim().toLowerCase();
    return term
      ? list.filter((cat) => `${cat.name} ${cat.description ?? ""}`.toLowerCase().includes(term))
      : list;
  }, [filters.catalogSearch, result?.categories]);

  const filteredDepartments = useMemo(() => {
    const list = result?.departments ?? [];
    const term = filters.catalogSearch.trim().toLowerCase();
    return term
      ? list.filter((dept) =>
          `${dept.acronym} ${dept.name} ${dept.description ?? ""}`.toLowerCase().includes(term),
        )
      : list;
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
        options: HELPDESK_CHANNEL_OPTIONS,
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
        options: HELPDESK_STATUS_OPTIONS,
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

  const runMutation = useCallback(
    async (task: () => Promise<string | void>) => {
      setSubmitting(true);
      resetNotice();
      try {
        const notice = await task();
        if (notice) setMutationNotice(notice);
        await load();
        return true;
      } catch (caught) {
        setMutationError(helpdeskFailure(caught));
        return false;
      } finally {
        setSubmitting(false);
      }
    },
    [load],
  );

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
    const ok = await runMutation(async () => {
      if (entryForm.id && entryForm.expectedEtag) {
        await service.updateEntry({
          ...payload,
          id: entryForm.id,
          expectedEtag: entryForm.expectedEtag,
        });
        return "Asistencia actualizada correctamente.";
      }
      await service.createEntry(payload);
      return "Asistencia registrada correctamente.";
    });
    if (ok) setEntryModalOpen(false);
  };

  const handleDeleteEntry = useCallback(
    (ticket: HelpdeskTicket) => {
      setConfirmDialog({
        open: true,
        title: "Eliminar asistencia",
        description: `¿Eliminar la asistencia ${ticket.code} (${ticket.requesterName})? Esta acción no se puede deshacer.`,
        confirmLabel: "Eliminar asistencia",
        onConfirm: () => {
          setConfirmDialog(null);
          void runMutation(async () => {
            await service.deleteEntry({ id: ticket.id, expectedEtag: ticket.etag });
            setSelected((prev) => (prev?.id === ticket.id ? null : prev));
            return `Asistencia ${ticket.code} eliminada.`;
          });
        },
      });
    },
    [runMutation, service],
  );

  const handleOpenEmailDraft = useCallback(
    async (ticket: HelpdeskTicket) => {
      setSubmitting(true);
      resetNotice();
      try {
        const draftRes = await service.openEmailDraft(
          buildNormalizedEmailDraftInput({
            to: ticket.email,
            ticketCode: ticket.code,
            requesterName: ticket.requesterName,
            category: ticket.category,
            status: ticket.status,
            reason: ticket.reason,
            solution: ticket.solution,
          }),
        );
        setMutationNotice(`Borrador de correo preparado (${draftRes.fileName}).`);
        setLastArtifactId(draftRes.artifactId);
      } catch (caught) {
        setMutationError(helpdeskFailure(caught));
      } finally {
        setSubmitting(false);
      }
    },
    [service],
  );

  const fetchTicketsExportRows = async (
    currentResult: HelpdeskReadResult,
    maxRows: number,
    signal: AbortSignal,
    onProgress: (loaded: number, total: number) => void,
  ) =>
    (
      await collectFilteredRows({
        currentItems: currentResult.tickets,
        currentPage: page,
        total: currentResult.total,
        maxRows,
        signal,
        onProgress,
        fetchPage: async (pageNum, limit) =>
          (await service.read({ ...query, page: pageNum, limit })).tickets,
      })
    ).items;

  const handleExportTicketsExcel = () => {
    const currentResult = result;
    if (!currentResult || currentResult.tickets.length === 0) return;
    openExcelExport({
      moduleTitle: "Bitácora de Mesa de Ayuda",
      itemLabel: "asistencias",
      totalCount: currentResult.total,
      currentPageCount: currentResult.tickets.length,
      activeFiltersSummary: describeActiveFilterTokens(bitacoraTokens, [
        ["Búsqueda", filters.ticketSearch],
      ]),
      defaultFileName: "bitacora_asistencias.xlsx",
      sheetName: "Bitacora",
      loadRows: async (selection, onProgress, signal) => {
        const exported =
          selection.scope === "page"
            ? currentResult.tickets
            : await fetchTicketsExportRows(currentResult, selection.maxRows, signal, onProgress);
        return buildTicketExcelRows(exported);
      },
    });
  };

  const handleExportTicketsPdf = () => {
    const currentResult = result;
    if (!currentResult || currentResult.tickets.length === 0) return;
    const activeSummary = describeActiveFilterTokens(bitacoraTokens, [
      ["Búsqueda", filters.ticketSearch],
    ]);
    openPdfExport({
      moduleTitle: "Bitácora de Mesa de Ayuda",
      itemLabel: "asistencias",
      totalCount: currentResult.total,
      currentPageCount: currentResult.tickets.length,
      activeFiltersSummary: activeSummary,
      defaultFileName: "reporte_mesa_ayuda.pdf",
      loadDocumentModel: async (selection, onProgress, signal) => {
        const exported =
          selection.scope === "page"
            ? currentResult.tickets
            : await fetchTicketsExportRows(currentResult, selection.maxRows, signal, onProgress);
        return {
          exportedCount: exported.length,
          model: buildTicketPdfModel({
            tickets: exported,
            totalTickets: currentResult.summary.totalTickets,
            resolvedTickets: currentResult.summary.resolvedTickets,
            activeSummary,
          }),
        };
      },
    });
  };

  const submitContactForm = async (event: FormEvent) => {
    event.preventDefault();
    const payload = {
      name: contactForm.name.trim(),
      department: contactForm.department.trim() || null,
      email: contactForm.email.trim() || null,
      phone: contactForm.phone.trim() || null,
      notes: contactForm.notes.trim() || null,
    };
    const ok = await runMutation(async () => {
      if (contactForm.id && contactForm.expectedEtag) {
        await service.updateContact({
          ...payload,
          id: contactForm.id,
          expectedEtag: contactForm.expectedEtag,
        });
        return "Contacto actualizado correctamente.";
      }
      await service.createContact(payload);
      return "Contacto creado correctamente.";
    });
    if (ok) setContactModalOpen(false);
  };

  const handleDeleteContact = useCallback(
    (contact: HelpdeskContact) => {
      setConfirmDialog({
        open: true,
        title: "Eliminar contacto",
        description: `¿Eliminar el contacto ${contact.name} del directorio?`,
        confirmLabel: "Eliminar contacto",
        onConfirm: () => {
          setConfirmDialog(null);
          void runMutation(async () => {
            await service.deleteContact({ id: contact.id, expectedEtag: contact.etag });
            return `Contacto ${contact.name} eliminado.`;
          });
        },
      });
    },
    [runMutation, service],
  );

  const submitMergeForm = async (event: FormEvent) => {
    event.preventDefault();
    const source = result?.contacts.find((c) => c.id === mergeSourceId);
    const target = result?.contacts.find((c) => c.id === mergeTargetId);
    if (!source || !target) return;
    const ok = await runMutation(async () => {
      await service.mergeContacts({
        sourceIds: [source.id],
        targetId: target.id,
        expectedEtag: target.etag,
        targetContact: {
          name: target.name,
          department: target.department,
          email: target.email,
          phone: target.phone,
          notes: target.notes,
        },
      });
      return `Contactos fusionados hacia ${target.name}.`;
    });
    if (ok) setMergeModalOpen(false);
  };

  const submitCategoryForm = async (event: FormEvent) => {
    event.preventDefault();
    const payload = {
      name: categoryForm.name.trim(),
      description: categoryForm.description.trim() || null,
    };
    const ok = await runMutation(async () => {
      if (categoryForm.id && categoryForm.expectedEtag) {
        await service.updateCategory({
          ...payload,
          id: categoryForm.id,
          expectedEtag: categoryForm.expectedEtag,
        });
        return "Categoría actualizada correctamente.";
      }
      await service.createCategory(payload);
      return "Categoría creada correctamente.";
    });
    if (ok) setCategoryModalOpen(false);
  };

  const handleDeleteCategory = useCallback(
    (category: HelpdeskCatalogItem) => {
      setConfirmDialog({
        open: true,
        title: "Eliminar categoría",
        description: `¿Eliminar la categoría "${category.name}" del catálogo?`,
        confirmLabel: "Eliminar categoría",
        onConfirm: () => {
          setConfirmDialog(null);
          void runMutation(async () => {
            await service.deleteCategory({ id: category.id, expectedEtag: category.etag });
            return `Categoría ${category.name} eliminada.`;
          });
        },
      });
    },
    [runMutation, service],
  );

  const isCatalogSearchActive = filters.catalogSearch.trim() !== "";

  const handleMoveCategory = useCallback(
    (index: number, direction: -1 | 1) => {
      if (!result || isCatalogSearchActive) return;
      const ids = swapAdjacentIds(result.categories, index, direction);
      if (!ids) return;
      void runMutation(async () => {
        await service.reorderCategories({ ids, expectedEtag: result.categoriesOrderEtag });
        return "Orden de categorías actualizado.";
      });
    },
    [isCatalogSearchActive, result, runMutation, service],
  );

  const submitDepartmentForm = async (event: FormEvent) => {
    event.preventDefault();
    const payload = { acronym: departmentForm.acronym.trim(), name: departmentForm.name.trim() };
    const ok = await runMutation(async () => {
      if (departmentForm.id && departmentForm.expectedEtag) {
        await service.updateDepartment({
          ...payload,
          id: departmentForm.id,
          expectedEtag: departmentForm.expectedEtag,
        });
        return "Dirección actualizada correctamente.";
      }
      await service.createDepartment(payload);
      return "Dirección creada correctamente.";
    });
    if (ok) setDepartmentModalOpen(false);
  };

  const handleDeleteDepartment = useCallback(
    (department: HelpdeskDepartment) => {
      setConfirmDialog({
        open: true,
        title: "Eliminar dirección",
        description: `¿Eliminar la dirección ${department.acronym} (${department.name}) del catálogo?`,
        confirmLabel: "Eliminar dirección",
        onConfirm: () => {
          setConfirmDialog(null);
          void runMutation(async () => {
            await service.deleteDepartment({ id: department.id, expectedEtag: department.etag });
            return `Dirección ${department.acronym} eliminada.`;
          });
        },
      });
    },
    [runMutation, service],
  );

  const handleMoveDepartment = useCallback(
    (index: number, direction: -1 | 1) => {
      if (!result || isCatalogSearchActive) return;
      const ids = swapAdjacentIds(result.departments, index, direction);
      if (!ids) return;
      void runMutation(async () => {
        await service.reorderDepartments({ ids, expectedEtag: result.departmentsOrderEtag });
        return "Orden de direcciones actualizado.";
      });
    },
    [isCatalogSearchActive, result, runMutation, service],
  );

  const ticketInspectorNav = useInspectorNavigation(
    visibleTickets,
    selected,
    setSelected,
    useCallback((item: HelpdeskTicket) => item.id, []),
  );

  const isInitialLoading = loading && result === null;
  const showDelayedLoading = useDelayedLoading(loading, 140);
  const hasOpenMutationModal =
    entryModalOpen ||
    contactModalOpen ||
    mergeModalOpen ||
    categoryModalOpen ||
    departmentModalOpen;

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
            onClearAll={() => {
              patchFilters({
                ticketSearch: "",
                channel: "",
                category: "",
                department: "",
                status: "",
                dateFrom: "",
                dateTo: "",
              });
              resetPage();
              setSelected(null);
            }}
            onExportExcel={handleExportTicketsExcel}
            onExportPdf={handleExportTicketsPdf}
            onSearchChange={(val) => setFilter("ticketSearch", val)}
            searchPlaceholder="Buscar asistencia..."
            searchValue={filters.ticketSearch}
            tokens={bitacoraTokens}
            totalCount={result ? result.total : null}
            extraActions={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  onClick={() => {
                    resetNotice();
                    setEntryForm({
                      ...emptyEntryForm,
                      occurredAt: formatLocalDateTime(),
                      lobbyFolio: initialFolioSeed,
                      category: result?.categories[0]?.name ?? "Incidencias técnicas",
                    });
                    setEntryModalOpen(true);
                  }}
                  size="sm"
                  variant="primary"
                >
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
            onClearAll={() => patchFilters({ contactSearch: "" })}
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
                    setMergeSourceId(first);
                    setMergeTargetId(result?.contacts[1]?.id ?? first);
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
        ) : (
          <UniversalFilterBar
            countLabel={tab === "categorias" ? "categorías" : "direcciones"}
            onClearAll={() => patchFilters({ catalogSearch: "" })}
            onSearchChange={(val) => setFilter("catalogSearch", val)}
            searchPlaceholder={
              tab === "categorias" ? "Filtrar categoría..." : "Filtrar dirección..."
            }
            searchValue={filters.catalogSearch}
            tokens={[]}
            totalCount={
              tab === "categorias" ? filteredCategories.length : filteredDepartments.length
            }
            extraActions={
              <Button
                onClick={() => {
                  resetNotice();
                  if (tab === "categorias") {
                    setCategoryForm(emptyCategoryForm);
                    setCategoryModalOpen(true);
                  } else {
                    setDepartmentForm(emptyDepartmentForm);
                    setDepartmentModalOpen(true);
                  }
                }}
                size="sm"
                variant="primary"
              >
                <Plus aria-hidden="true" className="mr-1 size-3.5" />
                {tab === "categorias" ? "Nueva categoría" : "Nueva dirección"}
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

        {mutationError && !hasOpenMutationModal ? (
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
          <HelpdeskBitacoraTab
            departmentChartData={analyticsSeries.byDepartment}
            detailTrigger={detailTrigger}
            inspectorNav={ticketInspectorNav}
            loading={loading}
            monthlyChartData={analyticsSeries.byMonth}
            onDeleteEntry={handleDeleteEntry}
            onEditEntry={openEditEntryModal}
            onOpenEmailDraft={(ticket) => void handleOpenEmailDraft(ticket)}
            onPageChange={setPage}
            onSelect={setSelected}
            page={page}
            pageSize={pageSize}
            selected={selected}
            total={result?.total ?? visibleTickets.length}
            visibleTickets={visibleTickets}
          />
        ) : tab === "directorio" ? (
          <HelpdeskDirectoryTab
            contacts={result?.contacts ?? []}
            onDeleteContact={(contact) => handleDeleteContact(contact)}
            onEditContact={(contact) => {
              resetNotice();
              setContactForm({
                id: contact.id,
                expectedEtag: contact.etag,
                name: contact.name,
                department: contact.department ?? "",
                email: contact.email ?? "",
                phone: contact.phone ?? "",
                notes: contact.notes ?? "",
              });
              setContactModalOpen(true);
            }}
          />
        ) : tab === "categorias" ? (
          <HelpdeskCategoriesTab
            allCategories={result?.categories ?? []}
            filteredCategories={filteredCategories}
            isCatalogSearchActive={isCatalogSearchActive}
            onDeleteCategory={handleDeleteCategory}
            onEditCategory={(cat) => {
              resetNotice();
              setCategoryForm({
                id: cat.id,
                expectedEtag: cat.etag,
                name: cat.name,
                description: cat.description ?? "",
              });
              setCategoryModalOpen(true);
            }}
            onMoveCategory={handleMoveCategory}
          />
        ) : (
          <HelpdeskDepartmentsTab
            allDepartments={result?.departments ?? []}
            filteredDepartments={filteredDepartments}
            isCatalogSearchActive={isCatalogSearchActive}
            onDeleteDepartment={handleDeleteDepartment}
            onEditDepartment={(dept) => {
              resetNotice();
              setDepartmentForm({
                id: dept.id,
                expectedEtag: dept.etag,
                acronym: dept.acronym,
                name: dept.name,
              });
              setDepartmentModalOpen(true);
            }}
            onMoveDepartment={handleMoveDepartment}
          />
        )}
      </div>

      <HelpdeskModals
        categories={result?.categories ?? []}
        categoryForm={categoryForm}
        categoryModalOpen={categoryModalOpen}
        confirmState={confirmDialog}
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
        onCloseConfirm={() => setConfirmDialog(null)}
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
