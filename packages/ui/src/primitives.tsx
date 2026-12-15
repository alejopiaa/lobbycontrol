import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { AlertCircle, Inbox, LoaderCircle, TriangleAlert } from "lucide-react";
import {
  cloneElement,
  isValidElement,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { cn } from "./utils.js";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover",
        secondary: "border border-border bg-surface text-foreground hover:bg-muted",
        destructive: "bg-danger text-danger-foreground hover:bg-danger-strong",
        ghost: "text-foreground hover:bg-muted",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-8 px-3",
        md: "h-10 px-4",
        lg: "h-11 px-6 text-base",
        icon: "size-10 p-0",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

/** Propiedades de configuración para {@link Button}, con soporte de delegación vía `asChild`. */
export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Delega el renderizado y clases al elemento hijo inmediato usando Radix `Slot`. */
  readonly asChild?: boolean;
}

/**
 * Botón reutilizable con variantes visuales y tamaños estandarizados.
 *
 * @example
 * ```tsx
 * <Button size="sm" variant="secondary">Guardar</Button>
 * ```
 */
export function Button({ asChild = false, className, size, type, variant, ...props }: ButtonProps) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      className={cn(buttonVariants({ size, variant }), className)}
      {...(!asChild ? { type: type ?? "button" } : type !== undefined ? { type } : {})}
      {...props}
    />
  );
}

/** Campo de entrada de texto estilizado con soporte de foco y estado inválido accesible. */
export function Input({
  className,
  type = "text",
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "flex h-10 w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger aria-invalid:ring-danger/20",
        className,
      )}
      type={type}
      {...props}
    />
  );
}

/** Selector nativo HTML estilizado acorde al sistema de diseño. */
export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "flex h-10 rounded-lg border border-input bg-surface px-3 py-2 text-sm text-foreground outline-none focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/30 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

/** Propiedades del contenedor de campo de formulario {@link Field}. */
export interface FieldProps extends HTMLAttributes<HTMLDivElement> {
  /** Texto de la etiqueta asociada al control mediante `htmlFor`. */
  readonly label: string;
  /** Identificador del control enlazado y prefijo para nodos de error o ayuda. */
  readonly htmlFor: string;
  /** Texto de ayuda mostrado cuando no hay error activo. */
  readonly description?: string | undefined;
  /** Mensaje de validación mostrado con `role="alert"` en reemplazo de la descripción. */
  readonly error?: string | undefined;
  /** Control de formulario envuelto. */
  readonly children: ReactNode;
}

/**
 * Agrupador accesible de etiqueta, control de entrada, ayuda y mensaje de error.
 *
 * @example
 * ```tsx
 * <Field htmlFor="correo" label="Correo electrónico">
 *   <Input id="correo" type="email" />
 * </Field>
 * ```
 */
export function Field({
  children,
  className,
  description,
  error,
  htmlFor,
  label,
  ...props
}: FieldProps) {
  const describedById = error
    ? `${htmlFor}-error`
    : description
      ? `${htmlFor}-description`
      : undefined;
  const enhancedChild = isValidElement<{
    "aria-describedby"?: string | undefined;
    "aria-invalid"?: boolean | "true" | "false" | undefined;
  }>(children)
    ? cloneElement(children, {
        ...(describedById
          ? {
              "aria-describedby":
                [children.props["aria-describedby"], describedById].filter(Boolean).join(" ") ||
                undefined,
            }
          : {}),
        ...(error && children.props["aria-invalid"] === undefined ? { "aria-invalid": true } : {}),
      })
    : children;

  return (
    <div className={cn("grid gap-2", className)} {...props}>
      <label className="text-sm font-medium text-foreground" htmlFor={htmlFor}>
        {label}
      </label>
      {enhancedChild}
      {error ? (
        <p
          className="flex items-center gap-1.5 text-sm text-danger"
          id={`${htmlFor}-error`}
          role="alert"
        >
          <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
          {error}
        </p>
      ) : description ? (
        <p className="text-sm text-muted-foreground" id={`${htmlFor}-description`}>
          {description}
        </p>
      ) : null}
    </div>
  );
}

/** Contenedor tarjeta con borde, fondo de superficie y elevación sutil. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-xl border border-border bg-surface shadow-sm", className)}
      {...props}
    />
  );
}

/** Cabecera con espaciado uniforme dentro de {@link Card}. */
export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("grid gap-1.5 p-6", className)} {...props} />;
}

/** Título semántico de {@link CardHeader}. */
export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("text-lg font-semibold tracking-tight", className)} {...props} />;
}

/** Texto descriptivo secundario dentro de {@link CardHeader}. */
export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

/** Área principal de contenido de {@link Card}. */
export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-6 pt-0", className)} {...props} />;
}

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
  {
    variants: {
      variant: {
        neutral: "border-border bg-muted text-muted-foreground",
        info: "border-info/25 bg-info-soft text-info-strong",
        success: "border-success/25 bg-success-soft text-success-strong",
        warning: "border-warning/25 bg-warning-soft text-warning-strong",
        danger: "border-danger/25 bg-danger-soft text-danger-strong",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);

/**
 * Etiqueta tipo píldora para estados breves o categorías con tono semántico.
 *
 * @example
 * ```tsx
 * <Badge variant="success">Vigente</Badge>
 * ```
 */
export function Badge({
  className,
  variant,
  ...props
}: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

/** Caja informativa con rol `status` para avisos en línea. */
export function Alert({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-lg border border-border bg-surface p-4 text-sm", className)}
      role="status"
      {...props}
    />
  );
}

/** Contenedor desplazable con tabla HTML estilizada base. */
export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-auto rounded-lg border border-border">
      <table className={cn("w-full border-collapse text-sm", className)} {...props} />
    </div>
  );
}

/** Cabecera `<thead>` para {@link Table}. */
export function TableHeader({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn("bg-muted/60 text-left", className)} {...props} />;
}

/** Cuerpo `<tbody>` con divisores de fila para {@link Table}. */
export function TableBody({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("divide-y divide-border", className)} {...props} />;
}

/** Fila `<tr>` con transición de resaltado al pasar el puntero. */
export function TableRow({ className, ...props }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn("transition-colors hover:bg-muted/50", className)} {...props} />;
}

/** Celda de encabezado `<th scope="col">` para {@link TableHeader}. */
export function TableHead({ className, ...props }: HTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn("h-11 px-4 font-medium text-muted-foreground", className)}
      scope="col"
      {...props}
    />
  );
}

/** Celda estándar `<td>` alineada verticalmente al centro. */
export function TableCell({ className, ...props }: HTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("px-4 py-3 align-middle", className)} {...props} />;
}

/** Propiedades de control para la barra de navegación {@link Pagination}. */
export interface PaginationProps {
  /** Página activa actual (base 1). */
  readonly page: number;
  /** Cantidad total de páginas disponibles. */
  readonly pageCount: number;
  /** Callback ejecutado con la nueva página solicitada. */
  readonly onPageChange: (page: number) => void;
}

/**
 * Controles accesibles de paginación anterior/siguiente con anuncio vivo de página actual.
 *
 * @example
 * ```tsx
 * <Pagination onPageChange={setPage} page={page} pageCount={5} />
 * ```
 */
export function Pagination({ onPageChange, page, pageCount }: PaginationProps) {
  return (
    <nav aria-label="Paginación" className="flex items-center justify-between gap-4">
      <Button
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        size="sm"
        variant="secondary"
      >
        Anterior
      </Button>
      <span aria-live="polite" className="text-sm text-muted-foreground">
        Página {page} de {pageCount}
      </span>
      <Button
        disabled={page >= pageCount}
        onClick={() => onPageChange(page + 1)}
        size="sm"
        variant="secondary"
      >
        Siguiente
      </Button>
    </nav>
  );
}

interface StateProps {
  readonly title: string;
  readonly description?: string | undefined;
  readonly action?: ReactNode | undefined;
}

function StateFrame({
  action,
  children,
  description,
  title,
}: StateProps & { readonly children: ReactNode }) {
  return (
    <div className="grid min-h-48 place-items-center rounded-xl border border-dashed border-border bg-surface p-8 text-center">
      <div className="grid max-w-md justify-items-center gap-3">
        {children}
        <h3 className="font-semibold">{title}</h3>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        {action}
      </div>
    </div>
  );
}

/** Estado visual centrado con indicador giratorio para cargas asíncronas. */
export function LoadingState({
  description,
  title = "Cargando",
}: Omit<StateProps, "title"> & { readonly title?: string }) {
  return (
    <StateFrame description={description} title={title}>
      <LoaderCircle
        aria-hidden="true"
        className="size-8 animate-spin text-primary motion-reduce:animate-none"
      />
      <span className="sr-only">Cargando</span>
    </StateFrame>
  );
}

/** Estado visual estándar para colecciones o búsquedas sin resultados. */
export function EmptyState(props: StateProps) {
  return (
    <StateFrame {...props}>
      <Inbox aria-hidden="true" className="size-8 text-muted-foreground" />
    </StateFrame>
  );
}

/** Estado visual estándar para fallos recuperables con acción opcional. */
export function ErrorState(props: StateProps) {
  return (
    <StateFrame {...props}>
      <TriangleAlert aria-hidden="true" className="size-8 text-danger" />
    </StateFrame>
  );
}
