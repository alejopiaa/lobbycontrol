import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

/** Opciones de configuración para {@link useQueryFilters}. */
export interface UseQueryFiltersOptions<TFilters extends Record<string, string>> {
  readonly initialFilters: TFilters;
  /** Clave única opcional para recordar los filtros en `sessionStorage` durante la sesión. */
  readonly storageKey?: string | undefined;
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
const EMPTY_DEBOUNCE_KEYS: readonly string[] = [];
const FILTER_STORAGE_PREFIX = "lobbycontrol:filters:";

/** Elimina todos los filtros tabulares recordados en `sessionStorage` para la sesión actual. */
export function clearPersistedQueryFilters(): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    const keysToRemove: string[] = [];
    for (let index = 0; index < window.sessionStorage.length; index += 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(FILTER_STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignora restricciones de almacenamiento de sesión.
  }
}

function readStoredFilters<TFilters extends Record<string, string>>(
  storageKey: string | undefined,
  initialFilters: TFilters,
): Partial<TFilters> | null {
  if (!storageKey || typeof window === "undefined" || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(`${FILTER_STORAGE_PREFIX}${storageKey}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const result: Record<string, string> = {};
    for (const key of Object.keys(initialFilters)) {
      const candidate = (parsed as Record<string, unknown>)[key];
      if (typeof candidate === "string") {
        result[key] = candidate;
      }
    }
    return result as Partial<TFilters>;
  } catch {
    return null;
  }
}

export function useQueryFilters<TFilters extends Record<string, string>>({
  debounceKeys = EMPTY_DEBOUNCE_KEYS,
  debounceMs = 300,
  initialFilters,
  onFiltersResetPage,
  seedFilters,
  storageKey,
  urlParamKeys,
}: UseQueryFiltersOptions<TFilters>): UseQueryFiltersResult<TFilters> {
  const [searchParams, setSearchParams] = useSearchParams();

  const resolvedInitial = useMemo(() => {
    const stored = readStoredFilters(storageKey, initialFilters);
    const next = {
      ...initialFilters,
      ...(stored ?? {}),
      ...(seedFilters ?? {}),
    } as TFilters;
    if (!urlParamKeys) return next;
    for (const [filterKey, paramName] of Object.entries(urlParamKeys)) {
      if (!paramName) continue;
      const paramVal = searchParams.get(paramName);
      if (paramVal !== null) {
        (next as Record<string, string>)[filterKey] = paramVal;
      }
    }
    return next;
    // Only seed from storage/URL on initial mount or explicit key mapping changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFilters, storageKey]);

  const [filters, setFilters] = useState<TFilters>(resolvedInitial);
  const [debouncedFilters, setDebouncedFilters] = useState<TFilters>(resolvedInitial);
  const filtersRef = useRef<TFilters>(resolvedInitial);
  const debounceTimerRef = useRef<number | null>(null);
  const debounceKeysKey = debounceKeys.join("\0");
  const debounceSet = useMemo(
    () => new Set<string>(debounceKeysKey ? debounceKeysKey.split("\0") : []),
    [debounceKeysKey],
  );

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

  const persistFilters = useCallback(
    (nextState: TFilters) => {
      if (!storageKey || typeof window === "undefined" || !window.sessionStorage) return;
      try {
        const hasChanges = Object.keys(initialFilters).some(
          (key) => (nextState[key] ?? "") !== (initialFilters[key] ?? ""),
        );
        const fullKey = `${FILTER_STORAGE_PREFIX}${storageKey}`;
        if (!hasChanges) {
          window.sessionStorage.removeItem(fullKey);
        } else {
          window.sessionStorage.setItem(fullKey, JSON.stringify(nextState));
        }
      } catch {
        // Ignora restricciones de almacenamiento de sesión.
      }
    },
    [initialFilters, storageKey],
  );

  const commitFilters = useCallback(
    (next: TFilters, shouldDebounce: boolean) => {
      filtersRef.current = next;
      setFilters(next);
      onFiltersResetPage?.();
      syncUrlParams(next);
      persistFilters(next);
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
    [debounceMs, onFiltersResetPage, persistFilters, syncUrlParams],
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
      const next = { ...filtersRef.current, [key]: value };
      commitFilters(next, debounceSet.has(key));
    },
    [commitFilters, debounceSet],
  );

  const patchFilters = useCallback(
    (patch: Partial<TFilters>) => {
      const next = { ...filtersRef.current, ...patch } as TFilters;
      const hasDebounced = Object.keys(patch).some((k) => debounceSet.has(k));
      commitFilters(next, hasDebounced);
    },
    [commitFilters, debounceSet],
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

  return useMemo(
    () => ({
      filters,
      debouncedFilters,
      setFilter,
      patchFilters,
      clearAll,
      activeCount,
    }),
    [activeCount, clearAll, debouncedFilters, filters, patchFilters, setFilter],
  );
}
