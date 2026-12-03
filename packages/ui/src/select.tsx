import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import type { ComponentPropsWithoutRef, ElementRef } from "react";
import { forwardRef } from "react";
import { cn } from "./utils.js";

/** Raíz del selector desplegable accesible basada en Radix Select. */
export const RadixSelect = SelectPrimitive.Root;
/** Agrupador lógico de opciones dentro de {@link RadixSelectContent}. */
export const RadixSelectGroup = SelectPrimitive.Group;
/** Marcador de texto seleccionado mostrado dentro de {@link RadixSelectTrigger}. */
export const RadixSelectValue = SelectPrimitive.Value;

/** Botón disparador del selector con icono indicador y estados de foco consistentes. */
export const RadixSelectTrigger = forwardRef<
  ElementRef<typeof SelectPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ children, className, ...props }, ref) => (
  <SelectPrimitive.Trigger
    className={cn(
      "inline-flex h-8 w-full items-center justify-between gap-2 rounded-md border border-input bg-surface px-2.5 py-1 text-xs text-foreground shadow-xs outline-none transition-colors placeholder:text-muted-foreground hover:bg-muted/40 focus:border-focus focus:ring-2 focus:ring-focus/30 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1",
      className,
    )}
    ref={ref}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
RadixSelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const RadixSelectScrollUpButton = forwardRef<
  ElementRef<typeof SelectPrimitive.ScrollUpButton>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    ref={ref}
    {...props}
  >
    <ChevronUp aria-hidden="true" className="size-3.5" />
  </SelectPrimitive.ScrollUpButton>
));
RadixSelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName;

const RadixSelectScrollDownButton = forwardRef<
  ElementRef<typeof SelectPrimitive.ScrollDownButton>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    ref={ref}
    {...props}
  >
    <ChevronDown aria-hidden="true" className="size-3.5" />
  </SelectPrimitive.ScrollDownButton>
));
RadixSelectScrollDownButton.displayName = SelectPrimitive.ScrollDownButton.displayName;

/** Lista flotante renderizada en portal que iguala el ancho del disparador en modo `popper`. */
export const RadixSelectContent = forwardRef<
  ElementRef<typeof SelectPrimitive.Content>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ children, className, position = "popper", ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      className={cn(
        "lc-popover-panel relative z-[var(--layer-popover)] max-h-72 min-w-32 overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-lg",
        position === "popper" && "translate-y-1",
        className,
      )}
      position={position}
      ref={ref}
      {...props}
    >
      <RadixSelectScrollUpButton />
      <SelectPrimitive.Viewport
        className={cn(
          "p-1",
          position === "popper" &&
            "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]",
        )}
      >
        {children}
      </SelectPrimitive.Viewport>
      <RadixSelectScrollDownButton />
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
RadixSelectContent.displayName = SelectPrimitive.Content.displayName;

/** Etiqueta de sección no seleccionable dentro de {@link RadixSelectGroup}. */
export const RadixSelectLabel = forwardRef<
  ElementRef<typeof SelectPrimitive.Label>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    className={cn("px-2 py-1 text-xs font-semibold text-muted-foreground", className)}
    ref={ref}
    {...props}
  />
));
RadixSelectLabel.displayName = SelectPrimitive.Label.displayName;

/** Opción seleccionable dentro de {@link RadixSelectContent} con indicador visual activo. */
export const RadixSelectItem = forwardRef<
  ElementRef<typeof SelectPrimitive.Item>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ children, className, ...props }, ref) => (
  <SelectPrimitive.Item
    className={cn(
      "relative flex w-full cursor-pointer select-none items-center rounded-sm py-1.5 pl-7 pr-2 text-xs outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      className,
    )}
    ref={ref}
    {...props}
  >
    <span className="absolute left-2 flex size-3.5 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check aria-hidden="true" className="size-3.5 text-primary" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
RadixSelectItem.displayName = SelectPrimitive.Item.displayName;

/** Línea divisoria visual entre grupos u opciones de {@link RadixSelectContent}. */
export const RadixSelectSeparator = forwardRef<
  ElementRef<typeof SelectPrimitive.Separator>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    className={cn("-mx-1 my-1 h-px bg-border", className)}
    ref={ref}
    {...props}
  />
));
RadixSelectSeparator.displayName = SelectPrimitive.Separator.displayName;
