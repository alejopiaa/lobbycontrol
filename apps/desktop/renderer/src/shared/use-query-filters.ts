import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

export interface UseQueryFiltersOptions<TFilters extends Record<string, string>> {
  readonly initialFilters: TFilters;
  readonly seedFilters?: Partial<TFilters> | undefined;
  readonly urlParamKeys?: Partial<Record<keyof TFilters & string, string>> | undefined;
  readonly debounceKeys?: ReadonlyArray<keyof TFilters & string> | undefined;
  readonly debounceMs?: number | undefined;
  readonly onFiltersResetPage?: (() => void) | undefined;
}

export interface UseQueryFiltersResult<TFilters extends Record<string, string>> {
  readonly filters: TFilters;
  readonly debouncedFilters: TFilters;
  readonly setFilter: <K extends keyof TFilters & string>(key: K, value: TFilters[K]) => void;
  readonly patchFilters: (patch: Partial<TFilters>) => void;
  readonly clearAll: () => void;
  readonly activeCount: number;
}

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
