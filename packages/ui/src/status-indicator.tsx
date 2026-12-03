import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./utils.js";

export type SemanticTone = "neutral" | "primary" | "success" | "warning" | "danger" | "info";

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
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs leading-tight transition-colors duration-150",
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

export interface StatusIndicatorProps
  extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof statusTextVariants> {
  readonly label: string;
  readonly mono?: boolean | undefined;
  readonly pulse?: boolean | undefined;
}

export function StatusIndicator({
  className,
  label,
  mono = false,
  pulse = false,
  tone = "neutral",
  ...props
}: StatusIndicatorProps) {
  return (
    <span className={cn(statusTextVariants({ tone }), mono && "font-mono", className)} {...props}>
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
      <span>{label}</span>
    </span>
  );
}
