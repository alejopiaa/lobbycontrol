import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Toaster as Sonner, toast } from "sonner";
import { useOptionalTheme } from "./theme.js";
import { cn } from "./utils.js";

/** Raíz del diálogo modal basada en Radix Dialog. */
export const Dialog = DialogPrimitive.Root;
/** Disparador declarativo que abre el {@link Dialog}. */
export const DialogTrigger = DialogPrimitive.Trigger;
/** Botón o acción declarativa para cerrar el {@link Dialog}. */
export const DialogClose = DialogPrimitive.Close;

/**
 * Panel modal centrado renderizado en portal con overlay y botón de cierre accesible.
 *
 * @example
 * ```tsx
 * <Dialog open={open} onOpenChange={setOpen}>
 *   <DialogContent>
 *     <DialogTitle>Título</DialogTitle>
 *   </DialogContent>
 * </Dialog>
 * ```
 */
export function DialogContent({
  children,
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="lc-overlay-backdrop fixed inset-0 z-[var(--layer-overlay)] bg-overlay/70 backdrop-blur-xs" />
      <DialogPrimitive.Content
        className={cn(
          "lc-dialog-panel fixed left-1/2 top-1/2 z-[var(--layer-overlay)] grid w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl border border-border bg-surface p-6 shadow-xl focus:outline-none",
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close className="absolute right-4 top-4 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">Cerrar</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/** Cabecera estructural del contenido de un {@link DialogContent}. */
export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("grid gap-2 text-left", className)} {...props} />;
}

/** Título accesible principal de un diálogo modal. */
export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("text-lg font-semibold", className)} {...props} />;
}

/** Texto descriptivo complementario anunciado por lectores de pantalla bajo {@link DialogTitle}. */
export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

/** Raíz del contenedor flotante basada en Radix Popover. */
export const Popover = PopoverPrimitive.Root;
/** Elemento que abre o alterna la visibilidad del {@link Popover}. */
export const PopoverTrigger = PopoverPrimitive.Trigger;

/**
 * Contenido flotante del popover renderizado en portal sobre las capas de interfaz.
 *
 * @example
 * ```tsx
 * <Popover>
 *   <PopoverTrigger asChild><button type="button">Abrir</button></PopoverTrigger>
 *   <PopoverContent>Opciones</PopoverContent>
 * </Popover>
 * ```
 */
export function PopoverContent({
  align = "center",
  className,
  sideOffset = 8,
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        className={cn(
          "lc-popover-panel z-[var(--layer-popover)] w-80 rounded-xl border border-border bg-surface p-4 text-foreground shadow-lg",
          className,
        )}
        sideOffset={sideOffset}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

/** Proveedor global de retardos y contexto compartido para tooltips. */
export function TooltipProvider({ children }: { readonly children: ReactNode }) {
  return <TooltipPrimitive.Provider delayDuration={350}>{children}</TooltipPrimitive.Provider>;
}

/** Raíz individual de un tooltip accesible. */
export const Tooltip = TooltipPrimitive.Root;
/** Elemento activador de foco o hover para el {@link Tooltip}. */
export const TooltipTrigger = TooltipPrimitive.Trigger;

/**
 * Burbuja informativa flotante renderizada en portal para {@link Tooltip}.
 *
 * @example
 * ```tsx
 * <Tooltip>
 *   <TooltipTrigger asChild><button type="button">Info</button></TooltipTrigger>
 *   <TooltipContent>Detalle contextual</TooltipContent>
 * </Tooltip>
 * ```
 */
export function TooltipContent({
  className,
  sideOffset = 6,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        className={cn(
          "lc-popover-panel z-[var(--layer-popover)] rounded-md bg-foreground px-3 py-1.5 text-xs text-background shadow-md",
          className,
        )}
        sideOffset={sideOffset}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}

/** Contenedor raíz de notificaciones toast basado en `sonner`. */
export function Toaster() {
  const themeContext = useOptionalTheme();
  return <Sonner closeButton richColors theme={themeContext?.resolvedTheme ?? "system"} />;
}

/** Fachada inmutable de utilidades para disparar notificaciones toast (`success`, `error`, `info`). */
export const notify = Object.freeze({
  success: (message: string) => toast.success(message),
  error: (message: string) => toast.error(message),
  info: (message: string) => toast.info(message),
});
