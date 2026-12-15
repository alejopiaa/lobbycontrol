import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./utils.js";

/** Paleta semántica compartida por indicadores de estado y segmentos de métricas. */
export type SemanticTone = "neutral" | "primary" | "success" | "warning" | "danger" | "info";

/** Variantes CSS del punto circular indicador asociado a un {@link SemanticTone}. */
export const semanticDotVariants = cva("inline-block size-1.5 shrink-0 rounded-full", {
  variants: {
    tone: {
      neutral: "bg-muted-foreground",
      primary: "bg-primary",
      success: "bg-success",
      warning: "bg-warning",
      danger: "bg-danger",
      info: "bg-info",
    },
  },
  defaultVariants: {
    tone: "neutral",
  },
});

const statusTextVariants = cva(
  "inline-flex max-w-full min-w-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs leading-tight transition-colors duration-150",
  {
    variants: {
      tone: {
        neutral: "bg-muted text-muted-foreground font-medium",
        primary: "bg-primary/10 font-semibold text-primary",
        success: "bg-success-soft font-semibold text-success-strong",
        warning: "bg-warning-soft font-semibold text-warning-strong",
        danger: "bg-danger-soft font-semibold text-danger-strong",
        info: "bg-info-soft font-semibold text-info-strong",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  },
);

/** Propiedades de presentación para {@link StatusIndicator}. */
export interface StatusIndicatorProps
  extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof statusTextVariants> {
  /** Texto visible del estado mostrado dentro de la píldora. */
  readonly label: string;
  /** Aplica tipografía monoespaciada al texto del estado. */
  readonly mono?: boolean | undefined;
  /** Activa un pulso animado en el punto indicador para estados en progreso. */
  readonly pulse?: boolean | undefined;
}

/**
 * Insignia de estado con punto semántico y animación de pulso opcional.
 *
 * @example
 * ```tsx
 * <StatusIndicator label="Publicado" tone="success" />
 * ```
 */
export function StatusIndicator({
  className,
  label,
  mono = false,
  pulse = false,
  title,
  tone = "neutral",
  ...props
}: StatusIndicatorProps) {
  return (
    <span
      className={cn(statusTextVariants({ tone }), mono && "font-mono", className)}
      title={title ?? label}
      {...props}
    >
      <span
        aria-hidden="true"
        className="relative inline-flex size-1.5 shrink-0 items-center justify-center"
      >
        {pulse ? (
          <span
            className={cn(
              semanticDotVariants({ tone }),
              "absolute inset-0 animate-ping opacity-75 motion-reduce:animate-none",
            )}
          />
        ) : null}
        <span className={cn(semanticDotVariants({ tone }), "relative")} />
      </span>
      <span className="truncate">{label}</span>
    </span>
  );
}
