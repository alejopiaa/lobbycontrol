import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentPropsWithoutRef, ElementRef } from "react";
import { forwardRef, useCallback, useLayoutEffect, useRef, useState } from "react";
import { cn } from "./utils.js";

/** Contenedor raíz de pestañas accesibles basado en Radix Tabs. */
export const Tabs = TabsPrimitive.Root;

const tabsListVariants = cva("inline-flex items-baseline", {
  variants: {
    variant: {
      editorial: "group/tabs-list relative gap-5 text-xs",
      subtle:
        "group/tabs-list relative flex-wrap items-center gap-1 rounded-lg bg-muted/75 p-1 text-xs",
    },
  },
  defaultVariants: {
    variant: "editorial",
  },
});

const tabsTriggerVariants = cva(
  "inline-flex items-center gap-1.5 whitespace-nowrap transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        editorial:
          "border-b-2 border-transparent pb-1.5 text-muted-foreground hover:text-foreground data-[state=active]:border-foreground data-[state=active]:font-bold data-[state=active]:text-foreground group-data-[has-pill=true]/tabs-list:data-[state=active]:border-transparent",
        subtle:
          "relative z-10 rounded-md px-2.5 py-1 font-medium text-muted-foreground hover:text-foreground data-[state=active]:bg-surface data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-xs group-data-[has-pill=true]/tabs-list:data-[state=active]:bg-transparent group-data-[has-pill=true]/tabs-list:data-[state=active]:shadow-none",
      },
    },
    defaultVariants: {
      variant: "editorial",
    },
  },
);

interface PillGeometry {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Lista de pestañas con indicador animado deslizante que mide el disparador activo vía observadores DOM.
 *
 * @example
 * ```tsx
 * <Tabs defaultValue="general">
 *   <TabsList variant="editorial">
 *     <TabsTrigger value="general">General</TabsTrigger>
 *   </TabsList>
 *   <TabsContent value="general">Contenido</TabsContent>
 * </Tabs>
 * ```
 */
export const TabsList = forwardRef<
  ElementRef<typeof TabsPrimitive.List>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.List> & VariantProps<typeof tabsListVariants>
>(({ children, className, variant = "editorial", ...props }, forwardedRef) => {
  const internalRef = useRef<ElementRef<typeof TabsPrimitive.List> | null>(null);
  const [pill, setPill] = useState<PillGeometry | null>(null);

  const setRefs = useCallback(
    (node: ElementRef<typeof TabsPrimitive.List> | null) => {
      internalRef.current = node;
      if (typeof forwardedRef === "function") {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef],
  );

  const measureActiveTrigger = useCallback(() => {
    if (variant !== "subtle" && variant !== "editorial") {
      setPill(null);
      return;
    }
    const listEl = internalRef.current;
    if (!listEl) return;
    const activeTrigger = listEl.querySelector<HTMLElement>('[data-state="active"]');
    if (!activeTrigger || activeTrigger.offsetWidth === 0 || activeTrigger.offsetHeight === 0) {
      setPill(null);
      return;
    }
    const next: PillGeometry = {
      left: activeTrigger.offsetLeft,
      top: activeTrigger.offsetTop,
      width: activeTrigger.offsetWidth,
      height: activeTrigger.offsetHeight,
    };
    setPill((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next,
    );
  }, [variant]);

  // Observa cambios en data-state (cambio de pestaña) y redimensionados para mantener alineada la píldora activa
  useLayoutEffect(() => {
    measureActiveTrigger();
    if (variant !== "subtle" && variant !== "editorial") return;
    const listEl = internalRef.current;
    if (!listEl) return;

    const mutationObserver =
      typeof MutationObserver !== "undefined" ? new MutationObserver(measureActiveTrigger) : null;
    mutationObserver?.observe(listEl, {
      attributes: true,
      attributeFilter: ["data-state"],
      characterData: true,
      childList: true,
      subtree: true,
    });

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measureActiveTrigger) : null;
    resizeObserver?.observe(listEl);

    return () => {
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [measureActiveTrigger, variant]);

  return (
    <TabsPrimitive.List
      className={cn(tabsListVariants({ variant }), className)}
      data-has-pill={pill ? "true" : undefined}
      ref={setRefs}
      {...props}
    >
      {variant === "subtle" && pill ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 rounded-md bg-surface shadow-xs transition-[transform,width,height] duration-200 ease-[var(--motion-ease-standard)] motion-reduce:transition-none"
          style={{
            transform: `translate3d(${pill.left}px, ${pill.top}px, 0)`,
            width: `${pill.width}px`,
            height: `${pill.height}px`,
          }}
        />
      ) : variant === "editorial" && pill ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 h-0.5 rounded-full bg-primary transition-[transform,width] duration-200 ease-[var(--motion-ease-standard)] motion-reduce:transition-none"
          style={{
            transform: `translate3d(${pill.left}px, 0, 0)`,
            width: `${pill.width}px`,
          }}
        />
      ) : null}
      {children}
    </TabsPrimitive.List>
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

/** Botón disparador de pestaña compatible con las variantes visuales `editorial` y `subtle`. */
export const TabsTrigger = forwardRef<
  ElementRef<typeof TabsPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> & VariantProps<typeof tabsTriggerVariants>
>(({ className, variant, ...props }, ref) => (
  <TabsPrimitive.Trigger
    className={cn(tabsTriggerVariants({ variant }), className)}
    ref={ref}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

/** Panel de contenido asociado a un {@link TabsTrigger}. */
export const TabsContent = forwardRef<
  ElementRef<typeof TabsPrimitive.Content>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    className={cn("lc-tab-panel focus-visible:outline-none", className)}
    ref={ref}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;
