import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

/** Opciones de configuración para {@link useQueryFilters}. */
export interface UseQueryFiltersOptions<TFilters extends Record<string, string>> {
  readonly initialFilters: TFilters;
  /** Valores iniciales opcionales que sobrescriben `initialFilters` antes de leer la URL. */
  readonly seedFilters?: Partial<TFilters> | undefined;
  /** Mapa clave-de-filtro a nombre de parámetro en `URLSearchParams` para sincronización bidireccional. */
  readonly urlParamKeys?: Partial<Record<keyof TFilters & string, string>> | undefined;
  /** Claves cuyo cambio actualiza `debouncedFilters` de forma diferida. */
  readonly debounceKeys?: ReadonlyArray<keyof TFilters & string> | undefined;
  readonly debounceMs?: number | undefined;
  /** Callback ejecutado inmediatamente tras cualquier cambio para reiniciar a la página 1. */
  readonly onFiltersResetPage?: (() => void) | undefined;
}

/** Estado y mutadores devueltos por {@link useQueryFilters}. */
export interface UseQueryFiltersResult<TFilters extends Record<string, string>> {
  /** Estado inmediato para inputs controlados. */
  readonly filters: TFilters;
  /** Estado estabilizado tras aplicar `debounceMs` a las claves configuradas. */
  readonly debouncedFilters: TFilters;
  readonly setFilter: <K extends keyof TFilters & string>(key: K, value: TFilters[K]) => void;
  readonly patchFilters: (patch: Partial<TFilters>) => void;
  readonly clearAll: () => void;
  readonly activeCount: number;
}

/**
 * Hook reutilizable para gestionar filtros tabulares con debounce selectivo y persistencia en query string.
 *
 * @param options - Filtros base, claves con debounce y mapeo opcional a parámetros de URL.
 * @returns Estado inmediato, estado con debounce y acciones de actualización o limpieza.
 * @example
 * ```tsx
 * const { filters, debouncedFilters, setFilter, clearAll } = useQueryFilters({
 *   initialFilters: { search: "", status: "" },
 *   debounceKeys: ["search"],
 * });
 * ```
 */
export function useQueryFilters<TFilters extends Record<string, string>>({
  debounceKeys = [],
  debounceMs = 300,
  initialFilters,
  onFiltersResetPage,
  seedFilters,
  urlParamKeys,
}: UseQueryFiltersOptions<TFilters>): UseQueryFiltersResult<TFilters> {
  const [searchParams, setSearchParams] = useSearchParams();

  const resolvedInitial = useMemo(() => {
    const base = seedFilters ? ({ ...initialFilters, ...seedFilters } as TFilters) : initialFilters;
    if (!urlParamKeys) return base;
    const next = { ...base };
    for (const [filterKey, paramName] of Object.entries(urlParamKeys)) {
      if (!paramName) continue;
      const paramVal = searchParams.get(paramName);
      if (paramVal !== null) {
        (next as Record<string, string>)[filterKey] = paramVal;
      }
    }
    return next;
    // Only seed from URL on initial mount or explicit key mapping changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFilters]);

  const [filters, setFilters] = useState<TFilters>(resolvedInitial);
  const [debouncedFilters, setDebouncedFilters] = useState<TFilters>(resolvedInitial);
  const debounceTimerRef = useRef<number | null>(null);
  const debounceSet = useMemo(() => new Set<string>(debounceKeys), [debounceKeys]);

  const syncUrlParams = useCallback(
    (nextState: TFilters) => {
      if (!urlParamKeys) return;
      const updated = new URLSearchParams(searchParams);
      let changed = false;
      for (const [filterKey, paramName] of Object.entries(urlParamKeys)) {
        if (!paramName) continue;
        const val = nextState[filterKey] ?? "";
        const initialVal = initialFilters[filterKey] ?? "";
        if (val && val !== initialVal) {
          if (updated.get(paramName) !== val) {
            updated.set(paramName, val);
            changed = true;
          }
        } else if (updated.has(paramName)) {
          updated.delete(paramName);
          changed = true;
        }
      }
      // Usa replace para no apilar cada cambio de filtro en el historial de navegación.
      if (changed) setSearchParams(updated, { replace: true });
    },
    [initialFilters, searchParams, setSearchParams, urlParamKeys],
  );

  const commitFilters = useCallback(
    (next: TFilters, shouldDebounce: boolean) => {
      setFilters(next);
      onFiltersResetPage?.();
      syncUrlParams(next);
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (shouldDebounce) {
        debounceTimerRef.current = window.setTimeout(() => {
          setDebouncedFilters(next);
        }, debounceMs);
      } else {
        setDebouncedFilters(next);
      }
    },
    [debounceMs, onFiltersResetPage, syncUrlParams],
  );

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const setFilter = useCallback(
    <K extends keyof TFilters & string>(key: K, value: TFilters[K]) => {
      const next = { ...filters, [key]: value };
      commitFilters(next, debounceSet.has(key));
    },
    [commitFilters, debounceSet, filters],
  );

  const patchFilters = useCallback(
    (patch: Partial<TFilters>) => {
      const next = { ...filters, ...patch } as TFilters;
      const anyDebounced = Object.keys(patch).some((k) => debounceSet.has(k));
      commitFilters(next, anyDebounced);
    },
    [commitFilters, debounceSet, filters],
  );

  const clearAll = useCallback(() => {
    commitFilters({ ...initialFilters }, false);
  }, [commitFilters, initialFilters]);

  const activeCount = useMemo(() => {
    let count = 0;
    for (const [key, val] of Object.entries(filters)) {
      if (val && val !== (initialFilters[key] ?? "")) {
        count += 1;
      }
    }
    return count;
  }, [filters, initialFilters]);

  return {
    filters,
    debouncedFilters,
    setFilter,
    patchFilters,
    clearAll,
    activeCount,
  };
}
