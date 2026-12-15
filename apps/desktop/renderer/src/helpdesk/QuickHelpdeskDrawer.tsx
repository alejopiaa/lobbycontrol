import type {
  HelpdeskCatalogItem,
  HelpdeskContact,
  HelpdeskDepartment,
  HelpdeskTicket,
} from "@lobbycontrol/contracts";
import { Badge, Button, Input, Select, notify, useForm, z, zodResolver } from "@lobbycontrol/ui";
import { FileDown, Headphones, Link2, Mail, Minus, Plus, RotateCcw, Save, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useSession } from "../session/SessionContext";
import { sanitizePdfDocumentModel } from "../shared/export-helpers";
import { formatLocalDateTime, formatLocalIsoDate } from "../shared/status-semantics";
import { buildNormalizedEmailDraftInput } from "./email-draft";

const quickTicketSchema = z.object({
  occurredAt: z.string().trim().min(4, "Ingresa fecha y hora."),
  channel: z.string().trim().min(1, "Selecciona un canal."),
  category: z.string().trim().min(1, "Selecciona una materia."),
  lobbyFolio: z.string().trim(),
  requesterName: z.string().trim().min(2, "Ingresa el nombre del solicitante."),
  department: z.string().trim().min(1, "Selecciona una dirección o unidad."),
  email: z.string().trim(),
  phone: z.string().trim(),
  represented: z.string().trim(),
  inquiry: z.string().trim().min(4, "Describe brevemente la consulta."),
  solution: z.string().trim(),
  status: z.enum(["resuelta", "seguimiento", "pendiente"]),
});

type QuickTicketValues = z.infer<typeof quickTicketSchema>;

const CHANNEL_LABELS: Readonly<Record<string, string>> = {
  telefono: "Teléfono",
  correo: "Correo",
  presencial: "Presencial",
  teams: "Teams / Virtual",
};

const STATUS_LABELS: Readonly<Record<string, string>> = {
  resuelta: "Resuelta",
  seguimiento: "En seguimiento",
  pendiente: "Pendiente",
};

function formatSubtitleDate(date: Date): string {
  return new Intl.DateTimeFormat("es-CL", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function buildDefaultValues(defaultCategory = ""): QuickTicketValues {
  return {
    occurredAt: formatLocalDateTime(),
    channel: "telefono",
    category: defaultCategory,
    lobbyFolio: "",
    requesterName: "",
    department: "",
    email: "",
    phone: "",
    represented: "",
    inquiry: "",
    solution: "",
    status: "resuelta",
  };
}

/**
 * Panel lateral deslizable para registrar rápidamente una asistencia desde cualquier ruta.
 *
 * @param props - Propiedades de control del cajón lateral.
 * @param props.open - Indica si el cajón debe mostrarse abierto.
 * @param props.onOpenChange - Callback invocado al solicitar apertura o cierre.
 * @param props.onDraftStateChange - Notifica al contenedor si existen datos sin guardar.
 */
export function QuickHelpdeskDrawer({
  onDraftStateChange,
  onOpenChange,
  open,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onDraftStateChange?: ((hasDraft: boolean) => void) | undefined;
}) {
  const { representations } = useSession();
  const [contacts, setContacts] = useState<readonly HelpdeskContact[]>([]);
  const [categories, setCategories] = useState<readonly HelpdeskCatalogItem[]>([]);
  const [departments, setDepartments] = useState<readonly HelpdeskDepartment[]>([]);
  const [recentFolios, setRecentFolios] = useState<readonly string[]>([]);
  const [contactId, setContactId] = useState<string | null>(null);
  const [savedTicket, setSavedTicket] = useState<HelpdeskTicket | null>(null);
  const [showContactSuggestions, setShowContactSuggestions] = useState(false);
  const [showSubjectSuggestions, setShowSubjectSuggestions] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [exportingAction, setExportingAction] = useState<"eml" | "pdf" | null>(null);
  const [openedAt, setOpenedAt] = useState(() => new Date());
  const [contactHighlightIndex, setContactHighlightIndex] = useState(-1);
  const [subjectHighlightIndex, setSubjectHighlightIndex] = useState(-1);
  // Mantiene el nodo montado durante la transición de salida antes de desmontar al cerrar.
  const [rendered, setRendered] = useState(open);

  const asideRef = useRef<HTMLElement | null>(null);
  const requesterInputRef = useRef<HTMLInputElement | null>(null);
  const prevOpenRef = useRef(false);
  const contactBlurTimerRef = useRef<number | null>(null);
  const subjectBlurTimerRef = useRef<number | null>(null);
  const firstCategory = categories[0]?.name ?? "";

  if (open && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    if (open || !rendered) return;
    const node = asideRef.current;
    const animName = node ? window.getComputedStyle(node).animationName : "";
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (!node || reducedMotion || !animName || animName === "none") {
      setRendered(false);
      return;
    }
    const finish = () => setRendered(false);
    node.addEventListener("animationend", finish, { once: true });
    const fallback = window.setTimeout(finish, 260);
    return () => {
      node.removeEventListener("animationend", finish);
      window.clearTimeout(fallback);
    };
  }, [open, rendered]);

  const form = useForm<QuickTicketValues>({
    resolver: zodResolver(quickTicketSchema),
    defaultValues: buildDefaultValues(),
  });

  const requesterNameValue = form.watch("requesterName");
  const representedValue = form.watch("represented");
  const departmentValue = form.watch("department");
  const categoryValue = form.watch("category");
  const emailValue = form.watch("email");
  const phoneValue = form.watch("phone");
  const folioValue = form.watch("lobbyFolio");
  const inquiryValue = form.watch("inquiry");
  const solutionValue = form.watch("solution");
  const channelValue = form.watch("channel");
  const statusValue = form.watch("status");
  const occurredAtValue = form.watch("occurredAt");

  const hasDraft = Boolean(
    savedTicket ||
    requesterNameValue.trim() ||
    emailValue.trim() ||
    phoneValue.trim() ||
    folioValue.trim() ||
    representedValue.trim() ||
    inquiryValue.trim() ||
    solutionValue.trim(),
  );

  useEffect(() => {
    return () => {
      if (contactBlurTimerRef.current !== null) window.clearTimeout(contactBlurTimerRef.current);
      if (subjectBlurTimerRef.current !== null) window.clearTimeout(subjectBlurTimerRef.current);
    };
  }, []);

  useEffect(() => {
    onDraftStateChange?.(hasDraft);
  }, [hasDraft, onDraftStateChange]);

  const hasDraftRef = useRef(hasDraft);
  const savedTicketRef = useRef(savedTicket);
  useEffect(() => {
    hasDraftRef.current = hasDraft;
    savedTicketRef.current = savedTicket;
  }, [hasDraft, savedTicket]);

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active || hasDraftRef.current || savedTicketRef.current) return;
      // Actualiza fecha/hora inicial solo si el cajón abre limpio para preservar borradores pausados.
      setOpenedAt(new Date());
      form.setValue("occurredAt", formatLocalDateTime(), { shouldDirty: false });
    });
    return () => {
      active = false;
    };
  }, [form, open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const focusTimer = window.setTimeout(() => {
      requesterInputRef.current?.focus();
    }, 0);

    void (async () => {
      try {
        const res = await window.lobbyControl.helpdesk.read({
          page: 1,
          limit: 20,
          ticketSearch: "",
          channel: "",
          category: "",
          status: "",
          dateFrom: "",
          dateTo: "",
          contactSearch: "",
        });
        if (cancelled || !res.ok) return;
        setContacts(res.data.contacts);
        setCategories(res.data.categories);
        setDepartments(res.data.departments);
        const folios = [
          ...new Set(
            res.data.tickets
              .map((ticket) => ticket.lobbyFolio?.trim() ?? "")
              .filter((folio) => folio.length > 0),
          ),
        ];
        setRecentFolios(folios);
        const defaultCat = res.data.categories[0]?.name ?? "";
        if (!form.getValues("category") && defaultCat) {
          form.setValue("category", defaultCat);
        }
      } catch {
        if (!cancelled) {
          setContacts([]);
          setCategories([]);
          setDepartments([]);
          setRecentFolios([]);
        }
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(focusTimer);
    };
  }, [form, open]);

  const requesterTerm = normalizeSearch(requesterNameValue);
  const contactMatches = !requesterTerm
    ? contacts.slice(0, 8)
    : contacts
        .filter((contact) =>
          normalizeSearch(
            `${contact.name} ${contact.department ?? ""} ${contact.email ?? ""}`,
          ).includes(requesterTerm),
        )
        .slice(0, 8);

  const subjectTerm = normalizeSearch(representedValue);
  const subjectMatches = !subjectTerm
    ? representations.slice(0, 8)
    : representations
        .filter((item) => normalizeSearch(`${item.name} ${item.rut}`).includes(subjectTerm))
        .slice(0, 8);

  const resetFormState = useCallback(
    (focusRequester: boolean) => {
      setContactId(null);
      setSavedTicket(null);
      setOpenedAt(new Date());
      setShowContactSuggestions(false);
      setShowSubjectSuggestions(false);
      setContactHighlightIndex(-1);
      setSubjectHighlightIndex(-1);
      form.reset(buildDefaultValues(firstCategory));
      if (focusRequester) {
        window.setTimeout(() => requesterInputRef.current?.focus(), 0);
      }
    },
    [firstCategory, form],
  );

  const handleSelectContact = (contact: HelpdeskContact) => {
    setContactId(contact.id);
    form.setValue("requesterName", contact.name, { shouldValidate: true });
    if (contact.department) {
      form.setValue("department", contact.department, { shouldValidate: true });
    }
    form.setValue("email", contact.email ?? "");
    form.setValue("phone", contact.phone ?? "");
    setShowContactSuggestions(false);
    setContactHighlightIndex(-1);
  };

  const handleSelectSubject = (subjectName: string) => {
    form.setValue("represented", subjectName);
    setShowSubjectSuggestions(false);
    setSubjectHighlightIndex(-1);
  };

  const handleSubmit = form.handleSubmit(async (values) => {
    setSubmitting(true);
    try {
      const payload = {
        occurredAt: values.occurredAt,
        channel: values.channel,
        requesterName: values.requesterName,
        department: values.department || null,
        email: values.email.trim() || null,
        phone: values.phone.trim() || null,
        category: values.category,
        lobbyFolio: values.lobbyFolio.trim() || null,
        reason: values.inquiry,
        solution: values.solution.trim() || null,
        status: values.status,
        represented: values.represented.trim() || null,
        contactId,
      };
      const res = savedTicket
        ? await window.lobbyControl.helpdesk.updateEntry({
            ...payload,
            id: savedTicket.id,
            expectedEtag: savedTicket.etag,
          })
        : await window.lobbyControl.helpdesk.createEntry(payload);

      if (!res.ok) {
        notify.error(res.error.message);
        return;
      }
      setSavedTicket(res.data.ticket);
      notify.success(
        savedTicket
          ? `Asistencia ${res.data.ticket.code} actualizada.`
          : `Asistencia ${res.data.ticket.code} registrada correctamente.`,
      );
      // Notifica a vistas activas de mesa de ayuda para recargar su listado sin acoplar estado global.
      window.dispatchEvent(new CustomEvent("lobbycontrol:helpdesk-updated"));
    } catch {
      notify.error("No se pudo guardar la atención técnica.");
    } finally {
      setSubmitting(false);
    }
  });

  const handleEmailDraft = async () => {
    const cleanName = requesterNameValue.trim();
    const cleanReason = inquiryValue.trim();
    const cleanCategory = (categoryValue || firstCategory || "Consultas generales").trim();
    if (!cleanName || !cleanReason) {
      notify.error("Ingresa al menos solicitante y motivo para generar el borrador.");
      return;
    }
    const ticketCode = savedTicket?.code ?? "AST-BORRADOR";
    setExportingAction("eml");
    try {
      const res = await window.lobbyControl.desktop.openEmailDraft(
        buildNormalizedEmailDraftInput({
          to: emailValue,
          ticketCode,
          requesterName: cleanName,
          category: cleanCategory,
          status: statusValue,
          reason: cleanReason,
          solution: solutionValue,
        }),
      );
      if (!res.ok) {
        notify.error(res.error.message);
        return;
      }
      notify.success(`Borrador de correo preparado (${res.data.fileName}).`);
    } catch {
      notify.error("No fue posible generar el borrador de correo.");
    } finally {
      setExportingAction(null);
    }
  };

  const handleExportPdf = async () => {
    const cleanName = requesterNameValue.trim();
    const cleanReason = inquiryValue.trim();
    const cleanCategory = (categoryValue || firstCategory || "Consultas generales").trim();
    if (!cleanName || !cleanReason) {
      notify.error("Ingresa al menos solicitante y motivo para exportar la ficha PDF.");
      return;
    }
    const ticketCode = savedTicket?.code ?? "AST-BORRADOR";
    const defaultName = `ficha_${ticketCode.replace(/[^A-Za-z0-9-_]/g, "_")}.pdf`;
    setExportingAction("pdf");
    let grantId: string | null = null;
    try {
      const target = await window.lobbyControl.desktop.selectSaveTarget({
        purpose: "pdf-report",
        defaultName,
      });
      if (!target.ok) {
        notify.error(target.error.message);
        return;
      }
      if (target.data.cancelled || !target.data.grantId) return;
      grantId = target.data.grantId;

      const generated = await window.lobbyControl.desktop.generatePdf({
        targetMode: "single-file",
        grantId,
        documentModel: sanitizePdfDocumentModel({
          title: `Ficha de Asistencia Técnica — ${ticketCode}`,
          subtitle: "Registro de atención — Mesa de Ayuda Ley del Lobby",
          reportCode: ticketCode,
          generatedAt: formatLocalIsoDate(),
          summary: [
            { label: "Código", value: ticketCode },
            { label: "Fecha y hora", value: occurredAtValue || formatLocalDateTime() },
            { label: "Canal", value: CHANNEL_LABELS[channelValue] ?? channelValue },
            { label: "Estado", value: STATUS_LABELS[statusValue] ?? statusValue },
            { label: "Solicitante", value: cleanName },
            { label: "Dirección / Unidad", value: departmentValue || "Sin especificar" },
            { label: "Correo", value: emailValue.trim() || "Sin registro" },
            { label: "Teléfono", value: phoneValue.trim() || "Sin registro" },
            { label: "Materia", value: cleanCategory },
            { label: "Folio Lobby", value: folioValue.trim() || "Sin folio" },
            {
              label: "Representado",
              value: representedValue.trim() || "No especificado",
            },
          ],
          sections: [
            {
              heading: "Detalle de la Atención",
              columns: ["Campo", "Contenido"],
              rows: [
                ["Motivo de consulta", cleanReason],
                [
                  "Orientación / Solución entregada",
                  solutionValue.trim() || "Sin orientación registrada.",
                ],
              ],
            },
          ],
          footerNote: "Documento generado desde Asistencia Técnica Rápida — LobbyControl",
        }),
      });
      if (!generated.ok) {
        notify.error(generated.error.message);
        return;
      }
      notify.success(`Ficha PDF generada (${target.data.fileName ?? defaultName}).`);
      void window.lobbyControl.desktop.revealArtifact(generated.data.artifactId);
    } catch {
      notify.error("No fue posible generar la ficha PDF.");
    } finally {
      if (grantId) {
        await window.lobbyControl?.desktop?.releaseFileGrant?.(grantId).catch(() => undefined);
      }
      setExportingAction(null);
    }
  };

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (showContactSuggestions || showSubjectSuggestions) {
        // Cierra primero los desplegables internos evitando que Escape cierre el cajón completo.
        event.stopPropagation();
        setShowContactSuggestions(false);
        setShowSubjectSuggestions(false);
        setContactHighlightIndex(-1);
        setSubjectHighlightIndex(-1);
        return;
      }
      onOpenChange(false);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void handleSubmit();
    }
  };

  if (!rendered) return null;

  const requesterRegister = form.register("requesterName");
  const representedRegister = form.register("represented");
  const canGenerateOutputs =
    requesterNameValue.trim().length > 0 && inquiryValue.trim().length > 0 && !submitting;

  return (
    <aside
      aria-hidden={!open || undefined}
      aria-label="Asistencia Técnica Rápida"
      className="lc-drawer-right fixed inset-y-0 right-0 z-[var(--layer-overlay)] flex w-full flex-col border-l border-border bg-surface shadow-2xl sm:w-md"
      data-state={open ? "open" : "closed"}
      onKeyDown={handlePanelKeyDown}
      ref={asideRef}
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/25 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Headphones aria-hidden="true" className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate font-mono text-xs font-black tracking-wide text-foreground">
                ASISTENCIA TÉCNICA
              </h2>
              <Badge className="shrink-0 font-mono" variant={savedTicket ? "success" : "neutral"}>
                {savedTicket?.code ?? "AST-NUEVA"}
              </Badge>
            </div>
            <p className="truncate font-mono text-xs text-muted-foreground">
              {formatSubtitleDate(openedAt)} · Ctrl+Shift+A
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            aria-label="Ocultar panel conservando borrador"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            onClick={() => onOpenChange(false)}
            title="Ocultar (conserva borrador)"
            type="button"
          >
            <Minus aria-hidden="true" className="size-4" />
          </button>
          <button
            aria-label="Cerrar y limpiar panel"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            onClick={() => {
              resetFormState(false);
              onOpenChange(false);
            }}
            title="Cerrar y descartar"
            type="button"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      </header>

      <form
        className="flex-1 space-y-3 overflow-y-auto px-4 py-3"
        id="quick-helpdesk-form"
        onSubmit={(event) => void handleSubmit(event)}
      >
        <section className="space-y-2.5 rounded-lg border border-border bg-background/40 p-3">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">
            1. Clasificación de la atención
          </h3>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1 text-xs font-medium text-foreground">
              <span>Fecha y Hora *</span>
              <Input
                aria-invalid={Boolean(form.formState.errors.occurredAt)}
                className="h-8 font-mono text-xs"
                {...form.register("occurredAt")}
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-foreground">
              <span>Canal *</span>
              <Select
                className="h-8 w-full text-xs"
                onChange={(event) => form.setValue("channel", event.target.value)}
                value={channelValue}
              >
                <option value="telefono">Teléfono</option>
                <option value="correo">Correo</option>
                <option value="presencial">Presencial</option>
                <option value="teams">Teams / Virtual</option>
              </Select>
            </label>

            <label className="space-y-1 text-xs font-medium text-foreground">
              <span>Materia *</span>
              <Select
                aria-invalid={Boolean(form.formState.errors.category)}
                className="h-8 w-full text-xs"
                onChange={(event) =>
                  form.setValue("category", event.target.value, { shouldValidate: true })
                }
                value={categoryValue}
              >
                {!categoryValue ? <option value="">Seleccionar materia...</option> : null}
                {categoryValue && !categories.some((cat) => cat.name === categoryValue) ? (
                  <option value={categoryValue}>{categoryValue}</option>
                ) : null}
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </Select>
            </label>

            <label className="space-y-1 text-xs font-medium text-foreground">
              <span>Folio (Opcional)</span>
              <Input
                className="h-8 font-mono text-xs"
                list="quick-hd-folio-list"
                placeholder="MU163..."
                {...form.register("lobbyFolio")}
              />
              <datalist id="quick-hd-folio-list">
                {recentFolios.map((folio) => (
                  <option key={folio} value={folio} />
                ))}
              </datalist>
            </label>
          </div>
          {form.formState.errors.occurredAt?.message ? (
            <p className="text-xs text-danger" role="alert">
              {form.formState.errors.occurredAt.message}
            </p>
          ) : null}
          {form.formState.errors.category?.message ? (
            <p className="text-xs text-danger" role="alert">
              {form.formState.errors.category.message}
            </p>
          ) : null}
        </section>

        <section className="space-y-2.5 rounded-lg border border-border bg-background/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">
              2. Datos del solicitante
            </h3>
            {contactId ? (
              <button
                className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-xs text-primary hover:bg-primary/20"
                onClick={() => setContactId(null)}
                title="Desvincular contacto guardado"
                type="button"
              >
                <Link2 aria-hidden="true" className="size-3" />
                <span>Contacto vinculado</span>
              </button>
            ) : null}
          </div>

          <div className="relative space-y-1">
            <label
              className="block text-xs font-medium text-foreground"
              htmlFor="quick-hd-requester"
            >
              Nombre completo del solicitante *
            </label>
            <input
              aria-autocomplete="list"
              aria-expanded={showContactSuggestions && contactMatches.length > 0}
              aria-invalid={Boolean(form.formState.errors.requesterName)}
              autoComplete="off"
              className="flex h-8 w-full rounded-lg border border-input bg-surface px-3 py-1 text-xs text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger aria-invalid:ring-danger/20"
              id="quick-hd-requester"
              placeholder="Buscar contacto existente o escribir nuevo..."
              {...requesterRegister}
              onBlur={(event) => {
                void requesterRegister.onBlur(event);
                if (contactBlurTimerRef.current !== null) {
                  window.clearTimeout(contactBlurTimerRef.current);
                }
                contactBlurTimerRef.current = window.setTimeout(() => {
                  setShowContactSuggestions(false);
                  setContactHighlightIndex(-1);
                }, 150);
              }}
              onChange={(event) => {
                void requesterRegister.onChange(event);
                setContactId(null);
                setShowContactSuggestions(true);
                setContactHighlightIndex(-1);
              }}
              onFocus={() => setShowContactSuggestions(true)}
              onKeyDown={(event) => {
                if (!showContactSuggestions || contactMatches.length === 0) return;
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setContactHighlightIndex((prev) => (prev + 1) % contactMatches.length);
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setContactHighlightIndex((prev) =>
                    prev <= 0 ? contactMatches.length - 1 : prev - 1,
                  );
                } else if (event.key === "Enter" && contactHighlightIndex >= 0) {
                  const chosen = contactMatches[contactHighlightIndex];
                  if (chosen) {
                    event.preventDefault();
                    handleSelectContact(chosen);
                  }
                }
              }}
              ref={(element: HTMLInputElement | null) => {
                requesterRegister.ref(element);
                requesterInputRef.current = element;
              }}
              type="text"
            />
            {showContactSuggestions && contactMatches.length > 0 ? (
              <div
                className="lc-dropdown-enter absolute left-0 right-0 top-full z-[var(--layer-popover)] mt-1 max-h-44 overflow-y-auto rounded-lg border border-border bg-surface shadow-lg"
                role="listbox"
              >
                {contactMatches.map((contact, idx) => (
                  <button
                    aria-selected={contactId === contact.id || contactHighlightIndex === idx}
                    className={`flex w-full items-center justify-between gap-2 border-b border-border/60 px-2.5 py-1.5 text-left text-xs last:border-b-0 hover:bg-muted ${
                      contactHighlightIndex === idx ? "bg-muted" : ""
                    }`}
                    key={contact.id}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      handleSelectContact(contact);
                    }}
                    role="option"
                    type="button"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-foreground">{contact.name}</div>
                      <div className="truncate font-mono text-xs text-muted-foreground">
                        {contact.department ?? "Sin dir."}
                        {contact.email ? ` · ${contact.email}` : ""}
                        {contact.phone ? ` · ${contact.phone}` : ""}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">
                      {contact.totalTickets}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
            {form.formState.errors.requesterName?.message ? (
              <p className="text-xs text-danger" role="alert">
                {form.formState.errors.requesterName.message}
              </p>
            ) : null}
          </div>

          <label className="block space-y-1 text-xs font-medium text-foreground">
            <span>Dirección / Unidad *</span>
            <Select
              aria-invalid={Boolean(form.formState.errors.department)}
              className="h-8 w-full text-xs"
              onChange={(event) =>
                form.setValue("department", event.target.value, { shouldValidate: true })
              }
              value={departmentValue}
            >
              <option value="">Seleccionar dirección...</option>
              {departmentValue && !departments.some((dept) => dept.acronym === departmentValue) ? (
                <option value={departmentValue}>{departmentValue}</option>
              ) : null}
              {departments.map((dept) => (
                <option key={dept.id} value={dept.acronym}>
                  {dept.acronym} — {dept.name}
                </option>
              ))}
            </Select>
            {form.formState.errors.department?.message ? (
              <p className="text-xs text-danger" role="alert">
                {form.formState.errors.department.message}
              </p>
            ) : null}
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1 text-xs font-medium text-foreground">
              <span>Correo electrónico</span>
              <Input
                className="h-8 text-xs"
                placeholder="nombre@maipu.cl"
                type="email"
                {...form.register("email")}
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-foreground">
              <span>Teléfono</span>
              <Input
                className="h-8 font-mono text-xs"
                placeholder="Anexo / fono"
                {...form.register("phone")}
              />
            </label>
          </div>

          <div className="relative space-y-1">
            <label
              className="block text-xs font-medium text-foreground"
              htmlFor="quick-hd-represented"
            >
              ¿En representación de algún sujeto pasivo? (Opcional)
            </label>
            <div className="relative">
              <Input
                aria-autocomplete="list"
                aria-expanded={showSubjectSuggestions && subjectMatches.length > 0}
                autoComplete="off"
                className="h-8 pr-7 text-xs"
                id="quick-hd-represented"
                placeholder="Buscar sujeto pasivo..."
                {...representedRegister}
                onBlur={(event) => {
                  void representedRegister.onBlur(event);
                  if (subjectBlurTimerRef.current !== null) {
                    window.clearTimeout(subjectBlurTimerRef.current);
                  }
                  subjectBlurTimerRef.current = window.setTimeout(() => {
                    setShowSubjectSuggestions(false);
                    setSubjectHighlightIndex(-1);
                  }, 150);
                }}
                onChange={(event) => {
                  void representedRegister.onChange(event);
                  setShowSubjectSuggestions(true);
                  setSubjectHighlightIndex(-1);
                }}
                onFocus={() => setShowSubjectSuggestions(true)}
                onKeyDown={(event) => {
                  if (!showSubjectSuggestions || subjectMatches.length === 0) return;
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setSubjectHighlightIndex((prev) => (prev + 1) % subjectMatches.length);
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setSubjectHighlightIndex((prev) =>
                      prev <= 0 ? subjectMatches.length - 1 : prev - 1,
                    );
                  } else if (event.key === "Enter" && subjectHighlightIndex >= 0) {
                    const chosen = subjectMatches[subjectHighlightIndex];
                    if (chosen) {
                      event.preventDefault();
                      handleSelectSubject(chosen.name);
                    }
                  }
                }}
              />
              {representedValue ? (
                <button
                  aria-label="Limpiar representado"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => form.setValue("represented", "")}
                  type="button"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>
            {showSubjectSuggestions && subjectMatches.length > 0 ? (
              <div
                className="lc-dropdown-enter absolute left-0 right-0 top-full z-[var(--layer-popover)] mt-1 max-h-40 overflow-y-auto rounded-lg border border-border bg-surface shadow-lg"
                role="listbox"
              >
                {subjectMatches.map((subject, idx) => (
                  <button
                    aria-selected={
                      representedValue === subject.name || subjectHighlightIndex === idx
                    }
                    className={`flex w-full items-center justify-between gap-2 border-b border-border/60 px-2.5 py-1.5 text-left text-xs last:border-b-0 hover:bg-muted ${
                      subjectHighlightIndex === idx ? "bg-muted" : ""
                    }`}
                    key={subject.rut}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      handleSelectSubject(subject.name);
                    }}
                    role="option"
                    type="button"
                  >
                    <span className="truncate font-medium text-foreground">{subject.name}</span>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">
                      {subject.rut}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        <section className="space-y-2.5 rounded-lg border border-border bg-background/40 p-3">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">
            3. Detalle de la atención
          </h3>

          <label className="block space-y-1 text-xs font-medium text-foreground">
            <span>Motivo de la Consulta *</span>
            <textarea
              aria-invalid={Boolean(form.formState.errors.inquiry)}
              className="h-20 w-full resize-none rounded-lg border border-input bg-surface px-3 py-2 text-xs text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/30"
              placeholder="Describe brevemente la consulta realizada..."
              {...form.register("inquiry")}
            />
            {form.formState.errors.inquiry?.message ? (
              <p className="text-xs text-danger" role="alert">
                {form.formState.errors.inquiry.message}
              </p>
            ) : null}
          </label>

          <label className="block space-y-1 text-xs font-medium text-foreground">
            <span>Orientación o Solución Entregada</span>
            <textarea
              className="h-20 w-full resize-none rounded-lg border border-input bg-surface px-3 py-2 text-xs text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/30"
              placeholder="Indica la orientación o respuesta brindada..."
              {...form.register("solution")}
            />
          </label>
        </section>

        <section className="space-y-2 rounded-lg border border-border bg-background/40 p-3">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">
            4. Estado de cierre
          </h3>

          <Select
            aria-label="Estado de cierre"
            className="h-8 w-full text-xs"
            onChange={(event) =>
              form.setValue(
                "status",
                event.target.value as "resuelta" | "seguimiento" | "pendiente",
              )
            }
            value={statusValue}
          >
            <option value="resuelta">Resuelta</option>
            <option value="seguimiento">En seguimiento</option>
            <option value="pendiente">Pendiente</option>
          </Select>
        </section>
      </form>

      <footer className="shrink-0 space-y-2 border-t border-border bg-surface px-4 py-3">
        <div className="grid grid-cols-5 gap-1.5">
          <Button
            className="h-8 px-1.5 text-xs"
            disabled={submitting || exportingAction !== null}
            onClick={() => resetFormState(true)}
            size="sm"
            title="Descartar cambios del formulario"
            type="button"
            variant="ghost"
          >
            <RotateCcw aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">Descartar</span>
          </Button>
          <Button
            className="h-8 px-1.5 text-xs"
            onClick={() => onOpenChange(false)}
            size="sm"
            title="Ocultar panel conservando borrador"
            type="button"
            variant="ghost"
          >
            <Minus aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">Ocultar</span>
          </Button>
          <Button
            className="h-8 px-1.5 text-xs"
            disabled={submitting || exportingAction !== null}
            onClick={() => resetFormState(true)}
            size="sm"
            title="Iniciar una nueva asistencia"
            type="button"
            variant="ghost"
          >
            <Plus aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">Nueva</span>
          </Button>
          <Button
            className="h-8 px-1.5 text-xs"
            disabled={!canGenerateOutputs || exportingAction !== null}
            onClick={() => void handleEmailDraft()}
            size="sm"
            title="Generar borrador de correo (.eml)"
            type="button"
            variant="ghost"
          >
            <Mail aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">Correo</span>
          </Button>
          <Button
            className="h-8 px-1.5 text-xs"
            disabled={!canGenerateOutputs || exportingAction !== null}
            onClick={() => void handleExportPdf()}
            size="sm"
            title="Exportar ficha PDF"
            type="button"
            variant="ghost"
          >
            <FileDown aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">PDF</span>
          </Button>
        </div>

        <Button
          className="w-full"
          disabled={submitting}
          form="quick-helpdesk-form"
          size="md"
          type="submit"
          variant="primary"
        >
          <Save aria-hidden="true" className="size-4" />
          <span>
            {submitting
              ? "Guardando..."
              : savedTicket
                ? "Actualizar (Ctrl+Enter)"
                : "Guardar (Ctrl+Enter)"}
          </span>
        </Button>
      </footer>
    </aside>
  );
}
