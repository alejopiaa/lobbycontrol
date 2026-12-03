import { Command as CommandPrimitive } from "cmdk";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import type { ComponentPropsWithoutRef, ElementRef } from "react";
import { forwardRef, useMemo, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "./overlays.js";
import { cn } from "./utils.js";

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

export interface ComboboxOption {
  readonly value: string;
  readonly label: string;
  readonly hint?: string | undefined;
  readonly keywords?: string | undefined;
}

export interface ComboboxListProps {
  readonly value: string;
  readonly options: ReadonlyArray<ComboboxOption>;
  readonly searchPlaceholder?: string | undefined;
  readonly emptyMessage?: string | undefined;
  readonly allOptionLabel?: string | undefined;
  readonly autoFocus?: boolean | undefined;
  readonly loading?: boolean | undefined;
  readonly onSelectValue: (value: string) => void;
}

function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function ComboboxList({
  allOptionLabel,
  autoFocus = false,
  emptyMessage = "Sin resultados",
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

  const filteredOptions = useMemo(() => {
    if (normalizedTerms.length === 0) return options;
    return options.filter((option) => {
      const haystack = normalizeSearchText(
        `${option.label} ${option.hint ?? ""} ${option.keywords ?? ""}`,
      );
      return normalizedTerms.every((term) => haystack.includes(term));
    });
  }, [normalizedTerms, options]);

  const statusText = loading && options.length === 0 ? "Cargando opciones..." : emptyMessage;

  return (
    <Command shouldFilter={false}>
      <CommandInput
        autoFocus={autoFocus}
        onValueChange={setSearch}
        placeholder={searchPlaceholder}
        value={search}
      />
      <CommandList>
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

export interface ComboboxProps {
  readonly value: string;
  readonly options: ReadonlyArray<ComboboxOption>;
  readonly placeholder?: string | undefined;
  readonly searchPlaceholder?: string | undefined;
  readonly emptyMessage?: string | undefined;
  readonly allOptionLabel?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
  readonly onChange: (value: string) => void;
}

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
  const selectedLabel = useMemo(
    () => options.find((item) => item.value === value)?.label ?? (value || null),
    [options, value],
  );

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <button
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
