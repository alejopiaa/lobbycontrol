import { Slot } from "@radix-ui/react-slot";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { cn } from "./utils.js";

/**
 * Construye la cadena de clases CSS para un elemento de navegación según su estado activo.
 *
 * @param active - Indica si el elemento corresponde a la vista actual.
 * @param className - Clases adicionales opcionales.
 */
export function navigationItemClass(active: boolean, className?: string): string {
  return cn(
    "rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-fast ease-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
    active
      ? "bg-primary text-primary-foreground"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
    className,
  );
}

/**
 * Contenedor semántico `<nav>` para agrupar enlaces o botones de navegación horizontal.
 *
 * @example
 * ```tsx
 * <Navigation aria-label="Principal">
 *   <NavigationItem active>Inicio</NavigationItem>
 * </Navigation>
 * ```
 */
export function Navigation({
  "aria-label": ariaLabel,
  className,
  ...props
}: HTMLAttributes<HTMLElement> & { readonly "aria-label": string }) {
  return (
    <nav aria-label={ariaLabel} className={cn("flex items-center gap-1", className)} {...props} />
  );
}

/** Propiedades de un elemento interactivo dentro de {@link Navigation}. */
export interface NavigationItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Marca el elemento como página actual mediante `aria-current="page"`. */
  readonly active?: boolean;
  /** Permite delegar el renderizado al elemento hijo mediante Radix `Slot`. */
  readonly asChild?: boolean;
  /** Contenido del enlace o botón de navegación. */
  readonly children: ReactNode;
}

/**
 * Elemento individual de navegación compatible con botones nativos o enlaces compuestos vía `asChild`.
 *
 * @example
 * ```tsx
 * <NavigationItem active={route === "home"}>Inicio</NavigationItem>
 * ```
 */
export function NavigationItem({
  active = false,
  asChild = false,
  children,
  className,
  ...props
}: NavigationItemProps) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      aria-current={active ? "page" : undefined}
      className={navigationItemClass(active, className)}
      {...props}
    >
      {children}
    </Component>
  );
}
