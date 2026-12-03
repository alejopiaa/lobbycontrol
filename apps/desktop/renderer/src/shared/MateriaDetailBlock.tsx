import { cn } from "@lobbycontrol/ui";
import { useState } from "react";

const LONG_MATTER_THRESHOLD = 400;

/** Propiedades de {@link MateriaDetailBlock}. */
export interface MateriaDetailBlockProps {
  readonly materia?: string | null | undefined;
  readonly detalleMateria?: string | null | undefined;
  /** Renderiza la salida dentro de `<dt>`/`<dd>` para integrarse en listas de definición `<dl>`. */
  readonly asDefinitionList?: boolean | undefined;
  /** Ocupa todo el alto flexible disponible dentro de un panel lateral con scroll interno. */
  readonly fillHeight?: boolean | undefined;
}

/**
 * Bloque reutilizable para mostrar la especificación completa de una materia y su clasificación.
 *
 * @param props - Textos de materia y modo de presentación según contenedor modal o lateral.
 * @example
 * ```tsx
 * <MateriaDetailBlock detalleMateria={item.detalleMateria} fillHeight materia={item.materia} />
 * ```
 */
export function MateriaDetailBlock({
  asDefinitionList = false,
  detalleMateria,
  fillHeight = false,
  materia,
}: MateriaDetailBlockProps) {
  const primary = detalleMateria?.trim() || null;
  const category = materia?.trim() || null;
  const effectivePrimary = primary ?? category ?? "Sin especificación registrada.";
  const showSecondaryCategory = Boolean(primary && category && primary !== category);
  const isLong = effectivePrimary.length > LONG_MATTER_THRESHOLD;

  // Vincula el estado expandido al texto vigente para colapsar automáticamente al cambiar de registro.
  const [expandedText, setExpandedText] = useState<string | null>(null);
  const expanded = expandedText === effectivePrimary;

  const toggleButton =
    !fillHeight && isLong ? (
      <button
        aria-expanded={expanded}
        className="shrink-0 font-mono text-xs text-primary underline hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        onClick={() =>
          setExpandedText((prev) => (prev === effectivePrimary ? null : effectivePrimary))
        }
        type="button"
      >
        {expanded ? "Contraer" : "Ver todo"}
      </button>
    ) : null;

  const primaryBoxClass = cn(
    "mt-1.5 whitespace-pre-wrap break-words rounded border border-border bg-muted/30 p-3 text-xs leading-relaxed text-foreground",
    fillHeight
      ? "min-h-0 flex-1 overflow-y-auto"
      : isLong && !expanded && "max-h-48 overflow-y-auto",
  );

  if (asDefinitionList) {
    return (
      <div className="sm:col-span-2">
        <dt className="flex items-center justify-between gap-2 font-mono text-xs uppercase text-muted-foreground">
          <span>Especificación de la materia</span>
          {toggleButton}
        </dt>
        <dd className={primaryBoxClass}>{effectivePrimary}</dd>
        {showSecondaryCategory ? (
          <dd className="mt-2 text-xs text-muted-foreground">
            <span className="font-mono uppercase">Clasificación:</span> {category}
          </dd>
        ) : null}
      </div>
    );
  }

  return (
    <div className={fillHeight ? "flex min-h-0 flex-1 flex-col" : undefined}>
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="font-mono text-xs uppercase text-muted-foreground">
          Especificación de la materia
        </div>
        {toggleButton}
      </div>
      <p className={primaryBoxClass}>{effectivePrimary}</p>
      {showSecondaryCategory ? (
        <p className="mt-2 shrink-0 text-xs text-muted-foreground">
          <span className="font-mono uppercase">Clasificación:</span> {category}
        </p>
      ) : null}
    </div>
  );
}
