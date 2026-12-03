import { ListFilter } from "lucide-react";
import { TruncatedText } from "./TruncatedText";

/** Propiedades de {@link SujetoPasivoCell}. */
export interface SujetoPasivoCellProps {
  readonly folio: string | null | undefined;
  readonly sujetoPasivo: string | null | undefined;
  readonly position: string | null | undefined;
  /** Etiqueta usada en el atributo accesible del botón de inspección. */
  readonly entityLabel: "solicitud" | "audiencia";
  /** Invocado con el botón disparador para restaurar foco al cerrar el detalle. */
  readonly onSelect: (trigger: HTMLButtonElement) => void;
}

/**
 * Celda interactiva de Sujeto Pasivo y cargo que abre el inspector lateral de detalle.
 *
 * @param props - Datos de la fila y manejador de selección.
 * @example
 * ```tsx
 * <SujetoPasivoCell entityLabel="solicitud" folio={row.folio} onSelect={openInspector} position={row.position} sujetoPasivo={row.sujetoPasivo} />
 * ```
 */
export function SujetoPasivoCell({
  entityLabel,
  folio,
  onSelect,
  position,
  sujetoPasivo,
}: SujetoPasivoCellProps) {
  return (
    <button
      aria-label={`Ver detalle de ${folio ?? sujetoPasivo ?? entityLabel}`}
      className="block w-full min-w-0 space-y-1 text-left focus-visible:underline focus-visible:outline-none"
      onClick={(event) => {
        // Evita propagar el clic al manejador de fila cuando la tabla define acciones propias.
        event.stopPropagation();
        onSelect(event.currentTarget);
      }}
      type="button"
    >
      <TruncatedText
        className="truncate font-medium text-foreground hover:text-primary"
        text={sujetoPasivo}
      />
      <TruncatedText className="truncate text-muted-foreground" text={position} />
    </button>
  );
}

/** Propiedades de {@link SujetoActivoCell}. */
export interface SujetoActivoCellProps {
  readonly sujetoActivo: string | null | undefined;
  readonly represented: string | null | undefined;
  readonly sujetoActivoRut: string | null | undefined;
  /** Callback opcional que habilita el botón rápido para filtrar por sujeto activo. */
  readonly onSelectRelated?: ((sujetoActivo: string) => void) | undefined;
}

/**
 * Celda de Sujeto Activo con acceso directo opcional para filtrar registros relacionados.
 *
 * @param props - Identidad del solicitante, representado y callback de filtro cruzado.
 * @example
 * ```tsx
 * <SujetoActivoCell onSelectRelated={filterByName} represented={row.represented} sujetoActivo={row.sujetoActivo} sujetoActivoRut={row.sujetoActivoRut} />
 * ```
 */
export function SujetoActivoCell({
  onSelectRelated,
  represented,
  sujetoActivo,
  sujetoActivoRut,
}: SujetoActivoCellProps) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <div className="min-w-0 flex-1 space-y-1">
        <TruncatedText className="truncate font-medium text-foreground" text={sujetoActivo} />
        <TruncatedText
          className="truncate text-muted-foreground"
          text={represented ?? sujetoActivoRut ?? "A nombre propio"}
        />
      </div>
      {onSelectRelated && sujetoActivo ? (
        <button
          aria-label={`Ver solicitudes relacionadas con ${sujetoActivo}`}
          className="mt-0.5 shrink-0 rounded-sm p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-primary/10 hover:text-primary group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          onClick={(event) => {
            // Aísla la acción de filtro rápido respecto al clic de selección de fila.
            event.stopPropagation();
            onSelectRelated(sujetoActivo);
          }}
          title={`Filtrar solicitudes relacionadas con ${sujetoActivo}`}
          type="button"
        >
          <ListFilter aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

/** Propiedades de {@link MateriaSummaryCell}. */
export interface MateriaSummaryCellProps {
  readonly materia: string | null | undefined;
  readonly detalleMateria: string | null | undefined;
}

/**
 * Resumen en hasta 2 líneas de la especificación de la materia cuando el panel lateral está cerrado.
 *
 * @param props - Categoría principal y detalle extendido de la materia.
 * @example
 * ```tsx
 * <MateriaSummaryCell detalleMateria={row.detalleMateria} materia={row.materia} />
 * ```
 */
export function MateriaSummaryCell({ detalleMateria, materia }: MateriaSummaryCellProps) {
  const specification = detalleMateria?.trim() || materia?.trim() || null;

  return (
    <TruncatedText
      className="line-clamp-2 break-words text-foreground"
      fallback="Sin especificación registrada"
      text={specification}
    />
  );
}
