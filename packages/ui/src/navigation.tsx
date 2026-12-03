import { Slot } from "@radix-ui/react-slot";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { cn } from "./utils.js";

export function navigationItemClass(active: boolean, className?: string): string {
  return cn(
    "rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-fast ease-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
    active
      ? "bg-primary text-primary-foreground"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
    className,
  );
}

export function Navigation({
  "aria-label": ariaLabel,
  className,
  ...props
}: HTMLAttributes<HTMLElement> & { readonly "aria-label": string }) {
  return (
    <nav aria-label={ariaLabel} className={cn("flex items-center gap-1", className)} {...props} />
  );
}

export interface NavigationItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly active?: boolean;
  readonly asChild?: boolean;
  readonly children: ReactNode;
}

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
