import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { cn } from "./utils.js";

/** Propiedades de configuración para el esquema maestro-detalle {@link UniversalMasterDetail}. */
export interface UniversalMasterDetailProps {
  /** Panel inspector lateral renderizado junto al contenido principal. */
  readonly inspector: ReactNode;
  /** Listado o contenido maestro que conserva el ancho restante. */
  readonly children: ReactNode;
  /** Clases CSS adicionales para el contenedor flexible. */
  readonly className?: string | undefined;
}

/**
 * Disposición maestro-detalle que muestra listado e inspector lado a lado en escritorio o apilados en pantalla angosta.
 *
 * @example
 * ```tsx
 * <UniversalMasterDetail inspector={selected ? <div /> : null}>
 *   <div />
 * </UniversalMasterDetail>
 * ```
 */
export function UniversalMasterDetail({
  children,
  className,
  inspector,
}: UniversalMasterDetailProps) {
  return (
    <div className={cn("flex flex-col gap-5 lg:flex-row lg:items-start", className)}>
      <div className="min-w-0 flex-1">{children}</div>
      {inspector}
    </div>
  );
}

/** Propiedades de configuración para el panel inspector lateral {@link UniversalInspectorLayout}. */
export interface UniversalInspectorLayoutProps {
  /** Indica si el inspector debe permanecer abierto. */
  readonly open: boolean;
  /** Callback invocado al solicitar apertura o cierre del inspector. */
  readonly onOpenChange: (open: boolean) => void;
  /** Título visible de la cabecera del inspector. */
  readonly title: string;
  /** Subtítulo técnico opcional bajo el título. */
  readonly subtitle?: string | undefined;
  /** Insignia opcional junto al título. */
  readonly headerBadge?: ReactNode | undefined;
  /** Botones rápidos ubicados junto al control de cierre. */
  readonly headerActions?: ReactNode | undefined;
  /** Bloque adicional opcional bajo la cabecera. */
  readonly headerExtra?: ReactNode | undefined;
  /** Etiqueta accesible para el elemento `<aside>`. */
  readonly ariaLabel?: string | undefined;
  /** Pie fijo opcional en la parte inferior del inspector. */
  readonly footer?: ReactNode | undefined;
  /** Navega al registro anterior cuando se muestra en contexto de lista. */
  readonly onPrevious?: (() => void) | undefined;
  /** Navega al registro siguiente cuando se muestra en contexto de lista. */
  readonly onNext?: (() => void) | undefined;
  /** Habilita el botón de navegación al elemento anterior. */
  readonly hasPrevious?: boolean | undefined;
  /** Habilita el botón de navegación al elemento siguiente. */
  readonly hasNext?: boolean | undefined;
  /** Indicador textual de posición actual dentro de la lista. */
  readonly positionLabel?: string | undefined;
  /** Referencia opcional al elemento que recuperará el foco al cerrar. */
  readonly returnFocusRef?: RefObject<HTMLElement | null> | undefined;
  /** Controla si el cuerpo central incorpora desplazamiento vertical automático. */
  readonly scrollableBody?: boolean | undefined;
  /** Clases CSS adicionales para el contenedor `<aside>`. */
  readonly className?: string | undefined;
  /** Contenido principal del inspector. */
  readonly children: ReactNode;
}

/**
 * Panel lateral derecho animado con navegación entre registros, cierre por Escape y desmontaje diferido.
 *
 * @example
 * ```tsx
 * <UniversalInspectorLayout onOpenChange={setOpen} open={open} title="Detalle">
 *   <p>Información</p>
 * </UniversalInspectorLayout>
 * ```
 */
export function UniversalInspectorLayout({
  ariaLabel,
  children,
  className,
  footer,
  hasNext,
  hasPrevious,
  headerActions,
  headerBadge,
  headerExtra,
  onNext,
  onOpenChange,
  onPrevious,
  open,
  positionLabel,
  returnFocusRef,
  scrollableBody = true,
  subtitle,
  title,
}: UniversalInspectorLayoutProps) {
  const [rendered, setRendered] = useState(open);
  const asideRef = useRef<HTMLElement | null>(null);
  const focusReturnTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (focusReturnTimerRef.current !== null) {
        window.clearTimeout(focusReturnTimerRef.current);
      }
    };
  }, []);

  // Mantiene montado el nodo durante la animación de salida antes de retirarlo del DOM
  if (open && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    if (open || !rendered) return;
    const node = asideRef.current;
    const animName = node ? window.getComputedStyle(node).animationName : "";
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (!node || reducedMotion || !animName || animName === "none") {
      const timer = window.setTimeout(() => setRendered(false), 0);
      return () => window.clearTimeout(timer);
    }
    const finish = () => setRendered(false);
    node.addEventListener("animationend", finish, { once: true });
    const fallback = window.setTimeout(finish, 220);
    return () => {
      node.removeEventListener("animationend", finish);
      window.clearTimeout(fallback);
    };
  }, [open, rendered]);

  const handleClose = useCallback(() => {
    onOpenChange(false);
    if (focusReturnTimerRef.current !== null) {
      window.clearTimeout(focusReturnTimerRef.current);
    }
    focusReturnTimerRef.current = window.setTimeout(() => {
      focusReturnTimerRef.current = null;
      returnFocusRef?.current?.focus();
    }, 0);
  }, [onOpenChange, returnFocusRef]);

  // Cierra el inspector con Escape y permite navegar entre registros con flechas arriba/abajo.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        handleClose();
        return;
      }
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (asideRef.current?.closest('[aria-hidden="true"], [inert]')) return;
      const candidate =
        (event.target instanceof Element ? event.target : null) ??
        (document.activeElement instanceof Element ? document.activeElement : null);
      if (
        candidate instanceof HTMLElement &&
        (candidate.tagName === "INPUT" ||
          candidate.tagName === "TEXTAREA" ||
          candidate.tagName === "SELECT" ||
          candidate.isContentEditable ||
          Boolean(
            candidate.closest(
              '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="combobox"], [role="listbox"]',
            ),
          ))
      ) {
        return;
      }
      if (event.key === "ArrowUp" && hasPrevious && onPrevious) {
        event.preventDefault();
        onPrevious();
        return;
      }
      if (event.key === "ArrowDown" && hasNext && onNext) {
        event.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleClose, hasNext, hasPrevious, onNext, onPrevious, open]);

  if (!rendered) return null;

  const showStepNav = Boolean(onPrevious || onNext);

  return (
    <aside
      aria-hidden={!open || undefined}
      aria-label={ariaLabel ?? title}
      className={cn(
        "lc-inspector-panel flex h-[min(43rem,calc(100vh-12.5rem))] w-full shrink-0 flex-col overflow-hidden rounded-none border border-border bg-surface lg:sticky lg:top-4 lg:w-[26rem]",
        className,
      )}
      data-state={open ? "open" : "closed"}
      inert={!open || undefined}
      ref={asideRef}
    >
      <header className="flex shrink-0 items-start justify-between gap-2 border-b border-border bg-muted/35 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate font-mono text-sm font-black tracking-tight text-foreground">
              {title}
            </h2>
            {headerBadge}
            {headerActions}
          </div>
          {subtitle ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {showStepNav ? (
            <div className="mr-1 inline-flex items-center gap-1">
              {positionLabel ? (
                <span className="px-1 font-mono text-xs text-muted-foreground">
                  {positionLabel}
                </span>
              ) : null}
              <button
                aria-label="Registro anterior"
                className="rounded border border-border bg-surface p-1 text-foreground transition-colors hover:bg-muted/60 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                disabled={!hasPrevious}
                onClick={onPrevious}
                title="Anterior (↑)"
                type="button"
              >
                <ChevronLeft aria-hidden="true" className="size-3.5" />
              </button>
              <button
                aria-label="Siguiente registro"
                className="rounded border border-border bg-surface p-1 text-foreground transition-colors hover:bg-muted/60 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                disabled={!hasNext}
                onClick={onNext}
                title="Siguiente (↓)"
                type="button"
              >
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          ) : null}
          <button
            aria-label="Cerrar panel"
            className="rounded border border-border bg-surface p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            onClick={handleClose}
            title="Ocultar panel"
            type="button"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      </header>

      {headerExtra ? (
        <div className="shrink-0 border-b border-border bg-background/60 px-3 py-2.5">
          {headerExtra}
        </div>
      ) : null}

      <div
        className={
          scrollableBody
            ? "min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs"
            : "flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 text-xs"
        }
      >
        {children}
      </div>

      {footer ? (
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 py-3">
          {footer}
        </footer>
      ) : null}
    </aside>
  );
}
