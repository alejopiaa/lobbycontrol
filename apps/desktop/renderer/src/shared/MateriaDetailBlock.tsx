import { cn } from "@lobbycontrol/ui";
import { useState } from "react";

const LONG_MATTER_THRESHOLD = 400;

export interface MateriaDetailBlockProps {
  readonly materia?: string | null | undefined;
  readonly detalleMateria?: string | null | undefined;
  readonly asDefinitionList?: boolean | undefined;
  readonly fillHeight?: boolean | undefined;
}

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
