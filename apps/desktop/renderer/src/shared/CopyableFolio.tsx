import { cn, notify } from "@lobbycontrol/ui";
import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { copyTextToClipboard } from "./copy-to-clipboard";
import { formatDisplayFolio } from "./status-semantics";

/** Propiedades de {@link CopyableFolio}. */
export interface CopyableFolioProps {
  readonly folio: string | null | undefined;
  /** Texto mostrado cuando no existe un folio válido. */
  readonly fallback?: string | undefined;
  readonly className?: string | undefined;
  /** Detiene la propagación del clic hacia filas o tarjetas contenedoras. */
  readonly stopPropagation?: boolean | undefined;
  /** Mantiene visible el ícono de copia en reposo sin esperar hover. */
  readonly showIdleIcon?: boolean | undefined;
  /** Renderiza únicamente el botón con ícono sin texto visible del folio. */
  readonly iconOnly?: boolean | undefined;
  /** Muestra el folio completo incluyendo su prefijo cuando está disponible. */
  readonly showFull?: boolean | undefined;
}

/**
 * Folio monoespaciado reutilizable que copia su identificador al portapapeles al hacer clic.
 *
 * @param props - Configuración visual y de copia del folio.
 * @example
 * ```tsx
 * <CopyableFolio folio={row.folio} showIdleIcon />
 * ```
 */
export function CopyableFolio({
  className,
  fallback = "Sin folio",
  folio,
  iconOnly = false,
  showFull = false,
  showIdleIcon = false,
  stopPropagation = true,
}: CopyableFolioProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const clean = folio?.trim() ?? "";
  const displayText = showFull ? clean : formatDisplayFolio(clean, fallback);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = useCallback(
    async (event: MouseEvent<HTMLButtonElement>) => {
      // Evita activar manejadores onClick de filas o tarjetas padre al copiar un folio inline.
      if (stopPropagation) event.stopPropagation();
      if (!clean) return;
      const copiedOk = await copyTextToClipboard(clean);
      if (!copiedOk) {
        notify.error("No se pudo copiar el folio al portapapeles.");
        return;
      }
      notify.success(`Folio ${clean} copiado al portapapeles.`);
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1600);
    },
    [clean, stopPropagation],
  );

  if (!clean) {
    if (iconOnly) return null;
    return <span className={cn("font-mono text-muted-foreground", className)}>{fallback}</span>;
  }

  return (
    <button
      aria-label={`Copiar folio ${clean}`}
      className={cn(
        iconOnly
          ? "inline-flex items-center justify-center rounded p-1 text-muted-foreground transition-all duration-150 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          : "group/folio -mx-1 inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1 py-0.5 text-left font-mono font-bold text-foreground transition-all duration-150 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
        copied && "bg-success-soft text-success-strong",
        className,
      )}
      onClick={(event) => void handleCopy(event)}
      title={copied ? `Copiado: ${clean}` : `Copiar folio ${clean}`}
      type="button"
    >
      {iconOnly ? null : <span className="whitespace-nowrap">{displayText}</span>}
      {copied ? (
        <Check aria-hidden="true" className="lc-pop-in size-3 shrink-0 text-success-strong" />
      ) : (
        <Copy
          aria-hidden="true"
          className={cn(
            "size-3 shrink-0 transition-opacity",
            iconOnly || showIdleIcon
              ? "opacity-75 group-hover/folio:opacity-100"
              : "opacity-0 group-hover/folio:opacity-80",
          )}
        />
      )}
    </button>
  );
}
