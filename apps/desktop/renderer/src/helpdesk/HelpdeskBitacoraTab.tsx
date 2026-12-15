import type { HelpdeskTicket } from "@lobbycontrol/contracts";
import {
  AccessibleBarChart,
  Button,
  EmptyState,
  StatusIndicator,
  UniversalInspectorLayout,
  UniversalMasterDetail,
  UniversalSplitLayout,
  UniversalTableLayout,
  type ChartDatum,
  type EditorialColumnDef,
} from "@lobbycontrol/ui";
import { Mail, Pencil, Trash2 } from "lucide-react";
import { useMemo, type MutableRefObject } from "react";
import { CopyableFolio } from "../shared/CopyableFolio";
import { formatShortDate } from "../shared/status-semantics";
import type { InspectorNavigation } from "../shared/use-inspector-navigation";

interface HelpdeskBitacoraTabProps {
  readonly loading: boolean;
  readonly visibleTickets: readonly HelpdeskTicket[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly onPageChange: (nextPage: number) => void;
  readonly selected: HelpdeskTicket | null;
  readonly onSelect: (ticket: HelpdeskTicket | null) => void;
  readonly detailTrigger: MutableRefObject<HTMLButtonElement | null>;
  readonly departmentChartData: readonly ChartDatum[];
  readonly monthlyChartData: readonly ChartDatum[];
  readonly inspectorNav: InspectorNavigation;
  readonly onEditEntry: (ticket: HelpdeskTicket) => void;
  readonly onDeleteEntry: (ticket: HelpdeskTicket) => void;
  readonly onOpenEmailDraft: (ticket: HelpdeskTicket) => void;
}

/** Pestaña de bitácora de Mesa de Ayuda con gráficos analíticos, tabla paginada e inspector lateral. */
export function HelpdeskBitacoraTab({
  departmentChartData,
  detailTrigger,
  inspectorNav,
  loading,
  monthlyChartData,
  onDeleteEntry,
  onEditEntry,
  onOpenEmailDraft,
  onPageChange,
  onSelect,
  page,
  pageSize,
  selected,
  total,
  visibleTickets,
}: HelpdeskBitacoraTabProps) {
  const hasDetail = Boolean(selected);

  const ticketColumns = useMemo<ReadonlyArray<EditorialColumnDef<HelpdeskTicket>>>(
    () => [
      {
        id: "code",
        header: "Código",
        mono: true,
        widthClass: "w-32",
        renderCell: (row) => (
          <button
            className="inline-block whitespace-nowrap text-left font-mono font-bold text-primary hover:underline focus-visible:underline focus-visible:outline-none"
            onClick={(event) => {
              event.stopPropagation();
              detailTrigger.current = event.currentTarget;
              onSelect(row);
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
        widthClass: !hasDetail ? "w-28" : "hidden xl:table-cell xl:w-28",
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
        widthClass: "w-32",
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
                onEditEntry(row);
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
                onOpenEmailDraft(row);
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
                onDeleteEntry(row);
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
    [detailTrigger, hasDetail, onDeleteEntry, onEditEntry, onOpenEmailDraft, onSelect],
  );

  if (visibleTickets.length === 0) {
    return (
      <EmptyState
        description="No hay asistencias coincidentes con los filtros activos."
        title="Bitácora sin resultados"
      />
    );
  }

  return (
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
                  <Button onClick={() => onEditEntry(selected)} size="sm" variant="secondary">
                    <Pencil aria-hidden="true" className="mr-1.5 size-3.5" />
                    Editar
                  </Button>
                  <Button onClick={() => onOpenEmailDraft(selected)} size="sm" variant="secondary">
                    <Mail aria-hidden="true" className="mr-1.5 size-3.5" />
                    Correo
                  </Button>
                </div>
              ) : undefined
            }
            hasNext={inspectorNav.hasNext}
            hasPrevious={inspectorNav.hasPrevious}
            headerBadge={
              selected ? (
                <StatusIndicator
                  label={selected.status}
                  tone={selected.status.toLowerCase().includes("resuel") ? "success" : "warning"}
                />
              ) : undefined
            }
            onNext={inspectorNav.onNext}
            onOpenChange={(open) => {
              if (!open) onSelect(null);
            }}
            onPrevious={inspectorNav.onPrevious}
            open={selected !== null}
            positionLabel={inspectorNav.positionLabel}
            returnFocusRef={detailTrigger}
            subtitle={
              selected ? `${formatShortDate(selected.occurredAt)} · ${selected.channel}` : undefined
            }
            title={selected?.code ?? "Detalle de asistencia"}
          >
            {selected ? (
              <dl className="grid grid-cols-1 gap-3 text-xs">
                <div>
                  <dt className="font-mono uppercase text-muted-foreground">Solicitante</dt>
                  <dd className="mt-1 font-medium text-foreground">{selected.requesterName}</dd>
                  <dd className="text-muted-foreground">
                    {selected.department ?? "Sin dirección"}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono uppercase text-muted-foreground">Contacto</dt>
                  <dd className="mt-1 text-foreground">{selected.email ?? "Sin correo"}</dd>
                  <dd className="text-muted-foreground">{selected.phone ?? "Sin teléfono"}</dd>
                </div>
                <div>
                  <dt className="font-mono uppercase text-muted-foreground">Categoría y Folio</dt>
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
                  <dt className="font-mono uppercase text-muted-foreground">Motivo de consulta</dt>
                  <dd className="mt-1 rounded border border-border bg-muted/30 p-3 text-foreground">
                    {selected.reason}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono uppercase text-muted-foreground">Solución entregada</dt>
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
          onPageChange={onPageChange}
          onRowClick={onSelect}
          page={page}
          pageSize={pageSize}
          rows={visibleTickets}
          selectedRowKey={selected?.id ?? null}
          totalItems={total}
        />
      </UniversalMasterDetail>
    </div>
  );
}
