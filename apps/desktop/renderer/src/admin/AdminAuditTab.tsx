import type { AdminAudit, AdminReadResult } from "@lobbycontrol/contracts";
import {
  Button,
  StatusIndicator,
  UniversalSplitLayout,
  UniversalTableLayout,
  type EditorialColumnDef,
} from "@lobbycontrol/ui";
import { AccessibleGroupedBarChart } from "@lobbycontrol/ui/chart";
import { ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { formatShortDate } from "../shared/status-semantics";
import { formatDateTimeLabel, type AuditMonthlyRow } from "./admin-helpers";
import { hasAuditSnapshotDiscrepancy, isAuditLiveCheckActive } from "./audit-utils";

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

function CollapsibleAuditSection({
  ariaLabel,
  children,
  countLabel,
  onToggle,
  open,
  title,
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

interface AdminAuditTabProps {
  readonly audits: readonly AdminAudit[];
  readonly auditTotal: number;
  readonly auditPage: number;
  readonly onAuditPageChange: (page: number) => void;
  readonly auditSnapshot: AdminReadResult["auditSnapshot"] | null;
  readonly monthlyAuditRows: ReadonlyArray<AuditMonthlyRow>;
  readonly liveAuditTotal: number;
  readonly latestSavedAudit: AdminAudit | null;
  readonly auditTotalDelta: number | null;
  readonly monthlySectionOpen: boolean;
  readonly onToggleMonthlySection: () => void;
  readonly weeklySectionOpen: boolean;
  readonly onToggleWeeklySection: () => void;
  readonly onNewAudit: () => void;
  readonly onEditAudit: (audit: AdminAudit) => void;
  readonly onDeleteAudit: (audit: AdminAudit) => void;
}

const WEEKLY_COUNT_FIELDS: ReadonlyArray<{
  readonly id: string;
  readonly header: string;
  readonly field:
    "entered" | "accepted" | "rejected" | "suspended" | "cancelled" | "delegated" | "published";
}> = [
  { id: "entered", header: "Ing.", field: "entered" },
  { id: "accepted", header: "Acep.", field: "accepted" },
  { id: "rejected", header: "Rech.", field: "rejected" },
  { id: "suspended", header: "Susp.", field: "suspended" },
  { id: "cancelled", header: "Canc.", field: "cancelled" },
  { id: "delegated", header: "Enc.", field: "delegated" },
  { id: "published", header: "Pub.", field: "published" },
];

/** Pestaña de control semanal y progresión histórica mensual en Administración. */
export function AdminAuditTab({
  auditPage,
  auditSnapshot,
  auditTotal,
  auditTotalDelta,
  audits,
  latestSavedAudit,
  liveAuditTotal,
  monthlyAuditRows,
  monthlySectionOpen,
  onAuditPageChange,
  onDeleteAudit,
  onEditAudit,
  onNewAudit,
  onToggleMonthlySection,
  onToggleWeeklySection,
  weeklySectionOpen,
}: AdminAuditTabProps) {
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
        suspended: row.audit.suspended,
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
        widthClass: "w-24",
        renderCell: (row) => (
          <span className="block truncate font-bold uppercase">{row.monthLabel}</span>
        ),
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
        widthClass: "w-36",
        renderCell: (row) => (
          <span className="whitespace-nowrap">{formatDateTimeLabel(row.occurredAt)}</span>
        ),
      },
      {
        id: "total",
        header: "Total",
        mono: true,
        renderCell: (row) => (
          <span className="whitespace-nowrap font-bold">{row.total.toLocaleString("es-CL")}</span>
        ),
      },
      ...WEEKLY_COUNT_FIELDS.map(({ field, header, id }): EditorialColumnDef<AdminAudit> => ({
        id,
        header,
        mono: true,
        renderCell: (row) => (
          <span className="whitespace-nowrap">{row[field].toLocaleString("es-CL")}</span>
        ),
      })),
      {
        id: "user",
        header: "Operador",
        widthClass: "w-48",
        renderCell: (row) => (
          <span className="block truncate" title={row.user ?? undefined}>
            {row.user ?? "—"}
          </span>
        ),
      },
      {
        id: "status",
        header: "Estado",
        widthClass: "w-36",
        renderCell: (row) => {
          const statusTone =
            row.status === "Cerrado"
              ? "success"
              : row.status === "En revisión"
                ? "warning"
                : "info";
          const isLatestOpenWithDiff =
            auditPage === 1 &&
            audits[0]?.id === row.id &&
            row.status !== "Cerrado" &&
            isAuditLiveCheckActive({
              id: row.id,
              initialStatus: row.status,
              occurredAt: row.occurredAt,
              initialOccurredAt: row.occurredAt,
            }) &&
            hasAuditSnapshotDiscrepancy(row, auditSnapshot);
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
        widthClass: "w-20",
        renderCell: (row) => (
          <div className="inline-flex items-center gap-1.5">
            <button
              aria-label={`Editar control semanal ${row.id}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => onEditAudit(row)}
              type="button"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
            </button>
            <button
              aria-label={`Eliminar control semanal ${row.id}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-danger"
              onClick={() => onDeleteAudit(row)}
              type="button"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ),
      },
    ],
    [auditPage, auditSnapshot, audits, onDeleteAudit, onEditAudit],
  );

  return (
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
        <Button onClick={onNewAudit} size="sm">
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
                  { key: "suspended", label: "Suspendida", fillVar: "var(--chart-3)" },
                  { key: "delegated", label: "Encomendada", fillVar: "var(--chart-2)" },
                  {
                    key: "cancelled",
                    label: "Cancelada",
                    fillVar: "var(--muted-foreground)",
                  },
                  { key: "entered", label: "Ingresada", fillVar: "var(--warning)" },
                ]}
                summary="Desglose mensual de solicitudes rechazadas, suspendidas, encomendadas, canceladas e ingresadas."
                title="Desglose Mensual por Estado"
              />
            }
          />
        </section>
      ) : null}
      <CollapsibleAuditSection
        ariaLabel="Progresión Mensual"
        countLabel={`${monthlyAuditRows.length} ${monthlyAuditRows.length === 1 ? "mes" : "meses"}`}
        onToggle={onToggleMonthlySection}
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
        countLabel={`${auditTotal} ${auditTotal === 1 ? "corte" : "cortes"}`}
        onToggle={onToggleWeeklySection}
        open={weeklySectionOpen}
        title="Registro Histórico Semanal"
      >
        <UniversalTableLayout
          columns={auditColumns}
          emptyMessage="Sin cortes semanales registrados."
          getRowKey={(row) => row.id}
          onPageChange={onAuditPageChange}
          page={auditPage}
          pageSize={10}
          rows={audits}
          totalItems={auditTotal}
        />
      </CollapsibleAuditSection>
    </div>
  );
}
