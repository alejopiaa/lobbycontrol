import { cva } from "class-variance-authority";
import type { ReactNode, RefObject } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./overlays.js";

const splitLeftVariants = cva("col-span-12 min-w-0", {
  variants: {
    ratio: {
      "7-5": "lg:col-span-7",
      "6-6": "lg:col-span-6",
      "8-4": "lg:col-span-8",
    },
  },
  defaultVariants: { ratio: "7-5" },
});

const splitRightVariants = cva("col-span-12 min-w-0 lg:border-l lg:border-border lg:pl-6", {
  variants: {
    ratio: {
      "7-5": "lg:col-span-5",
      "6-6": "lg:col-span-6",
      "8-4": "lg:col-span-4",
    },
  },
  defaultVariants: { ratio: "7-5" },
});

/**
 * Contenedor dividido en columna principal y columna secundaria para formularios o detalle.
 *
 * @example
 * ```tsx
 * <UniversalSplitLayout left={<div />} right={<div />} />
 * ```
 */
export function UniversalSplitLayout({
  left,
  ratio = "7-5",
  right,
}: {
  readonly left: ReactNode;
  readonly right: ReactNode;
  readonly ratio?: "7-5" | "6-6" | "8-4" | undefined;
}) {
  return (
    <div className="grid grid-cols-12 gap-8 pt-4">
      <div className={splitLeftVariants({ ratio })}>{left}</div>
      <div className={splitRightVariants({ ratio })}>{right}</div>
    </div>
  );
}

/** Propiedades de configuración para el diálogo modal estándar {@link UniversalModalLayout}. */
export interface UniversalModalLayoutProps {
  /** Controla la visibilidad del diálogo. */
  readonly open: boolean;
  /** Callback invocado al abrir o cerrar el diálogo. */
  readonly onOpenChange: (open: boolean) => void;
  /** Título mostrado en la cabecera del diálogo. */
  readonly title: string;
  /** Subtítulo descriptivo opcional bajo el título. */
  readonly subtitle?: string | undefined;
  /** Insignia opcional alineada junto al título. */
  readonly headerBadge?: ReactNode | undefined;
  /** Pie opcional con botones de acción alineados. */
  readonly footer?: ReactNode | undefined;
  /** Ancho máximo del modal (`md`, `lg`, `xl`). */
  readonly size?: "md" | "lg" | "xl" | undefined;
  /** Referencia opcional al elemento que recuperará el foco al cerrar el diálogo. */
  readonly returnFocusRef?: RefObject<HTMLElement | null> | undefined;
  /** Contenido principal desplazable del modal. */
  readonly children: ReactNode;
}

const modalSizeVariants = cva("max-h-[85vh] overflow-y-auto", {
  variants: {
    size: {
      md: "max-w-lg",
      lg: "max-w-2xl",
      xl: "max-w-4xl",
    },
  },
  defaultVariants: { size: "lg" },
});

/**
 * Diálogo modal accesible con restauración explícita de foco al cerrar.
 *
 * @example
 * ```tsx
 * <UniversalModalLayout open={open} onOpenChange={setOpen} title="Confirmación">
 *   <p>Contenido del diálogo</p>
 * </UniversalModalLayout>
 * ```
 */
export function UniversalModalLayout({
  children,
  footer,
  headerBadge,
  onOpenChange,
  open,
  returnFocusRef,
  size = "lg",
  subtitle,
  title,
}: UniversalModalLayoutProps) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className={modalSizeVariants({ size })}
        onCloseAutoFocus={
          returnFocusRef
            ? (event) => {
                event.preventDefault();
                returnFocusRef.current?.focus();
              }
            : undefined
        }
      >
        <DialogHeader className="border-b border-border pb-3 pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="font-mono text-base font-black tracking-tight">
              {title}
            </DialogTitle>
            {headerBadge}
          </div>
          {subtitle ? (
            <DialogDescription>{subtitle}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{title}</DialogDescription>
          )}
        </DialogHeader>
        <div className="space-y-4 py-1 text-xs">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
