import { Tooltip, TooltipContent, TooltipTrigger } from "@lobbycontrol/ui";

const MAX_TOOLTIP_CHARS = 350;

/** Propiedades de {@link TruncatedText}. */
export interface TruncatedTextProps {
  readonly text: string | null | undefined;
  /** Valor de respaldo mostrado cuando `text` es nulo o está vacío. */
  readonly fallback?: string | undefined;
  readonly className?: string | undefined;
}

/**
 * Texto truncable reutilizable que muestra el contenido recortado en tooltip al superar el límite.
 *
 * @param props - Texto principal, respaldo opcional y clases CSS de truncamiento.
 * @example
 * ```tsx
 * <TruncatedText className="truncate" text={row.sujetoPasivo} />
 * ```
 */
export function TruncatedText({ text, fallback = "—", className }: TruncatedTextProps) {
  const normalized = text?.trim() ?? "";
  if (normalized.length === 0) {
    return <div className={className}>{fallback}</div>;
  }

  const tooltipText =
    normalized.length > MAX_TOOLTIP_CHARS
      ? `${normalized.slice(0, MAX_TOOLTIP_CHARS).trimEnd()}… (abre el detalle para leer completo)`
      : normalized;

  return (
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        <div className={className} title={tooltipText}>
          {normalized}
        </div>
      </TooltipTrigger>
      <TooltipContent className="max-w-md whitespace-normal break-words text-xs leading-relaxed">
        {tooltipText}
      </TooltipContent>
    </Tooltip>
  );
}
