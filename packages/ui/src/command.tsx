import { Command as CommandPrimitive } from "cmdk";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import type { ComponentPropsWithoutRef, ElementRef } from "react";
import { forwardRef, useId, useMemo, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "./overlays.js";
import { cn } from "./utils.js";

/** Contenedor raíz estilizado de paleta de comandos basado en `cmdk`. */
export const Command = forwardRef<
  ElementRef<typeof CommandPrimitive>,
  ComponentPropsWithoutRef<typeof CommandPrimitive>
>(({ className, ...props }, ref) => (
  <CommandPrimitive
    className={cn(
      "flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground",
      className,
    )}
    ref={ref}
    {...props}
  />
));
Command.displayName = CommandPrimitive.displayName;

/** Campo de búsqueda integrado del menú {@link Command}. */
export const CommandInput = forwardRef<
  ElementRef<typeof CommandPrimitive.Input>,
  ComponentPropsWithoutRef<typeof CommandPrimitive.Input>
>(({ className, ...props }, ref) => (
  <div className="flex items-center border-b border-border px-2.5">
    <Search aria-hidden="true" className="mr-2 size-3.5 shrink-0 text-muted-foreground" />
    <CommandPrimitive.Input
      className={cn(
        "flex h-8 w-full bg-transparent py-1.5 text-xs outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      ref={ref}
      {...props}
    />
  </div>
));
CommandInput.displayName = CommandPrimitive.Input.displayName;

/** Contenedor desplazable de resultados para {@link Command}. */
export const CommandList = forwardRef<
  ElementRef<typeof CommandPrimitive.List>,
  ComponentPropsWithoutRef<typeof CommandPrimitive.List>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.List
    className={cn("max-h-60 overflow-y-auto overflow-x-hidden", className)}
    ref={ref}
    {...props}
  />
));
CommandList.displayName = CommandPrimitive.List.displayName;

/** Estado vacío mostrado cuando ninguna opción coincide en {@link Command}. */
export const CommandEmpty = forwardRef<
  ElementRef<typeof CommandPrimitive.Empty>,
  ComponentPropsWithoutRef<typeof CommandPrimitive.Empty>
>((props, ref) => (
  <CommandPrimitive.Empty
    className="py-4 text-center text-xs text-muted-foreground"
    ref={ref}
    {...props}
  />
));
CommandEmpty.displayName = CommandPrimitive.Empty.displayName;

/** Agrupación visual de opciones dentro de {@link CommandList}. */
export const CommandGroup = forwardRef<
  ElementRef<typeof CommandPrimitive.Group>,
  ComponentPropsWithoutRef<typeof CommandPrimitive.Group>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Group
    className={cn(
      "overflow-hidden p-1 text-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground",
      className,
    )}
    ref={ref}
    {...props}
  />
));
CommandGroup.displayName = CommandPrimitive.Group.displayName;

/** Línea divisoria horizontal entre grupos de {@link Command}. */
export const CommandSeparator = forwardRef<
  ElementRef<typeof CommandPrimitive.Separator>,
  ComponentPropsWithoutRef<typeof CommandPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Separator
    className={cn("-mx-1 h-px bg-border", className)}
    ref={ref}
    {...props}
  />
));
CommandSeparator.displayName = CommandPrimitive.Separator.displayName;

/** Elemento seleccionable individual dentro de {@link CommandGroup}. */
export const CommandItem = forwardRef<
  ElementRef<typeof CommandPrimitive.Item>,
  ComponentPropsWithoutRef<typeof CommandPrimitive.Item>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Item
    className={cn(
      "relative flex cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-xs outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50",
      className,
    )}
    ref={ref}
    {...props}
  />
));
CommandItem.displayName = CommandPrimitive.Item.displayName;

/** Opción seleccionable mostrada en {@link ComboboxList} y {@link Combobox}. */
export interface ComboboxOption {
  /** Valor interno emitido al seleccionar la opción. */
  readonly value: string;
  /** Etiqueta principal visible en la lista y en el disparador. */
  readonly label: string;
  /** Texto secundario opcional mostrado bajo la etiqueta principal. */
  readonly hint?: string | undefined;
  /** Palabras clave adicionales consideradas durante el filtrado local. */
  readonly keywords?: string | undefined;
}

/** Propiedades de configuración para la lista filtrable {@link ComboboxList}. */
export interface ComboboxListProps {
  /** Valor seleccionado actualmente. */
  readonly value: string;
  /** Catálogo de opciones disponibles para elegir. */
  readonly options: ReadonlyArray<ComboboxOption>;
  /** Placeholder del campo de búsqueda interno. */
  readonly searchPlaceholder?: string | undefined;
  /** Mensaje mostrado cuando el filtro no arroja coincidencias. */
  readonly emptyMessage?: string | undefined;
  /** Etiqueta de la opción inicial que limpia el filtro retornando cadena vacía. */
  readonly allOptionLabel?: string | undefined;
  /** Si es verdadero, enfoca el buscador al montar la lista. */
  readonly autoFocus?: boolean | undefined;
  /** Muestra un esqueleto de carga en lugar de las opciones. */
  readonly loading?: boolean | undefined;
  /** Identificador DOM opcional de la lista para asociar `aria-controls`. */
  readonly listId?: string | undefined;
  /** Callback invocado con el nuevo valor seleccionado. */
  readonly onSelectValue: (value: string) => void;
}

function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Lista buscable reutilizable con normalización Unicode insensible a tildes y diacríticos.
 *
 * @example
 * ```tsx
 * <ComboboxList
 *   allOptionLabel="Todos"
 *   onSelectValue={setSelected}
 *   options={[{ value: "a", label: "Opción A" }]}
 *   value={selected}
 * />
 * ```
 */
export function ComboboxList({
  allOptionLabel,
  autoFocus = false,
  emptyMessage = "Sin resultados",
  listId,
  loading = false,
  onSelectValue,
  options,
  searchPlaceholder = "Buscar...",
  value,
}: ComboboxListProps) {
  const [search, setSearch] = useState("");
  const normalizedTerms = useMemo(
    () => normalizeSearchText(search).split(/\s+/).filter(Boolean),
    [search],
  );

  const indexedOptions = useMemo(
    () =>
      options.map((option) => ({
        option,
        haystack: normalizeSearchText(
          `${option.label} ${option.hint ?? ""} ${option.keywords ?? ""}`,
        ),
      })),
    [options],
  );

  const filteredOptions = useMemo(() => {
    if (normalizedTerms.length === 0) return options;
    return indexedOptions
      .filter(({ haystack }) => normalizedTerms.every((term) => haystack.includes(term)))
      .map(({ option }) => option);
  }, [indexedOptions, normalizedTerms, options]);

  const statusText = loading && options.length === 0 ? "Cargando opciones..." : emptyMessage;

  return (
    /* Se desactiva el filtro ASCII nativo de cmdk para aplicar búsqueda insensible a acentos NFD */
    <Command shouldFilter={false}>
      <CommandInput
        autoFocus={autoFocus}
        onValueChange={setSearch}
        placeholder={searchPlaceholder}
        value={search}
      />
      <CommandList id={listId}>
        {filteredOptions.length === 0 && !allOptionLabel ? (
          <div className="py-4 text-center text-xs text-muted-foreground">{statusText}</div>
        ) : null}
        <CommandGroup>
          {allOptionLabel && normalizedTerms.length === 0 ? (
            <CommandItem
              onSelect={() => {
                setSearch("");
                onSelectValue("");
              }}
              value="__all__"
            >
              <Check
                aria-hidden="true"
                className={cn("size-3.5", value === "" ? "opacity-100" : "opacity-0")}
              />
              <span>{allOptionLabel}</span>
            </CommandItem>
          ) : null}
          {filteredOptions.length === 0 && allOptionLabel ? (
            <div className="py-4 text-center text-xs text-muted-foreground">{statusText}</div>
          ) : null}
          {filteredOptions.map((option) => (
            <CommandItem
              key={option.value}
              onSelect={() => {
                setSearch("");
                onSelectValue(option.value === value ? "" : option.value);
              }}
              value={option.value}
            >
              <Check
                aria-hidden="true"
                className={cn(
                  "size-3.5 shrink-0",
                  value === option.value ? "opacity-100" : "opacity-0",
                )}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{option.label}</div>
                {option.hint ? (
                  <div className="truncate text-xs text-muted-foreground">{option.hint}</div>
                ) : null}
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

/** Propiedades de configuración para el selector desplegable {@link Combobox}. */
export interface ComboboxProps {
  /** Valor activo seleccionado. */
  readonly value: string;
  /** Lista de opciones disponibles en el popover. */
  readonly options: ReadonlyArray<ComboboxOption>;
  /** Texto mostrado en el botón cuando no hay selección ni etiqueta global. */
  readonly placeholder?: string | undefined;
  /** Placeholder del buscador dentro del popover. */
  readonly searchPlaceholder?: string | undefined;
  /** Mensaje mostrado cuando ninguna opción coincide con la búsqueda. */
  readonly emptyMessage?: string | undefined;
  /** Etiqueta de la opción que restablece la selección a vacío. */
  readonly allOptionLabel?: string | undefined;
  /** Deshabilita la apertura e interacción del control. */
  readonly disabled?: boolean | undefined;
  /** Clases CSS aplicadas al botón disparador. */
  readonly className?: string | undefined;
  /** Callback ejecutado cuando cambia la selección o se limpia a vacío. */
  readonly onChange: (value: string) => void;
}

/**
 * Control selector con popover y búsqueda integrada por teclado.
 *
 * @example
 * ```tsx
 * <Combobox
 *   onChange={setUnidad}
 *   options={[{ value: "sec", label: "Secretaría" }]}
 *   placeholder="Seleccionar unidad"
 *   value={unidad}
 * />
 * ```
 */
export function Combobox({
  allOptionLabel,
  className,
  disabled = false,
  emptyMessage = "Sin resultados",
  onChange,
  options,
  placeholder = "Seleccionar...",
  searchPlaceholder = "Buscar...",
  value,
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const selectedLabel = useMemo(
    () => options.find((item) => item.value === value)?.label ?? (value || null),
    [options, value],
  );

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <button
          aria-controls={listId}
          aria-expanded={open}
          className={cn(
            "inline-flex h-8 w-full items-center justify-between gap-2 rounded-md border border-input bg-surface px-2.5 py-1 text-left text-xs text-foreground shadow-xs outline-none transition-colors hover:bg-muted/40 focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/30 disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
          disabled={disabled}
          role="combobox"
          type="button"
        >
          <span className={cn("truncate", !selectedLabel && "text-muted-foreground")}>
            {selectedLabel ?? placeholder}
          </span>
          <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <ComboboxList
          allOptionLabel={allOptionLabel}
          autoFocus
          emptyMessage={emptyMessage}
          listId={listId}
          onSelectValue={(next) => {
            onChange(next);
            setOpen(false);
          }}
          options={options}
          searchPlaceholder={searchPlaceholder}
          value={value}
        />
      </PopoverContent>
    </Popover>
  );
}
