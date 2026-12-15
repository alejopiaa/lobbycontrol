import {
  buildDirectionCatalogOptions,
  classifyPositionDirection,
  resolveDirectionKeyFilter,
  type SujetoPasivoCatalogItem,
} from "@lobbycontrol/contracts";
import type { FilterDatePreset, FilterTokenDef, FilterTokenSelectOption } from "@lobbycontrol/ui";
import { useEffect, useMemo, useState } from "react";
import { useOptionalDashboard } from "../dashboard/DashboardContext";

/** Valores permitidos para filtrar vigencia de cargos en el catálogo. */
export type ValidityValue = "" | "vigentes" | "no_vigentes";

/** Forma común de filtros de alcance jerárquico y temporal compartida entre vistas. */
export interface SubjectScopeState {
  readonly validity: string;
  readonly direction: string;
  readonly sujetoPasivo?: string | undefined;
  readonly position?: string | undefined;
  readonly dateFrom: string;
  readonly dateTo: string;
}

/** Subconjunto de cambios emitidos al actualizar los filtros de alcance. */
export interface SubjectScopePatch {
  readonly validity?: string;
  readonly direction?: string;
  readonly sujetoPasivo?: string;
  readonly position?: string;
  readonly dateFrom?: string;
  readonly dateTo?: string;
}

/** Opciones de configuración para {@link useSubjectScopeFilters}. */
export interface UseSubjectScopeFiltersOptions {
  readonly state: SubjectScopeState;
  readonly onChange: (patch: SubjectScopePatch) => void;
  readonly includeValidity?: boolean | undefined;
  readonly includeDirection?: boolean | undefined;
  readonly includeSubject?: boolean | undefined;
  readonly includePosition?: boolean | undefined;
  readonly includeDateRange?: boolean | undefined;
  /** Etiqueta prefijo mostrada en los tokens de fecha desde/hasta. */
  readonly dateRangeLabel?: string | undefined;
  /** Catálogo pre-cargado inyectable para evitar llamadas IPC cuando la vista ya dispone de él. */
  readonly inlineCatalog?: readonly SujetoPasivoCatalogItem[] | undefined;
  /** Permite desactivar la carga automática del catálogo desde dashboard IPC. */
  readonly autoLoadCatalog?: boolean | undefined;
}

const VALIDITY_OPTIONS: ReadonlyArray<FilterTokenSelectOption> = [
  { value: "vigentes", label: "Solo Vigentes" },
  { value: "no_vigentes", label: "No Vigentes / Cesados" },
];

function matchesDirection(position: string, directionInput: string): boolean {
  const key = resolveDirectionKeyFilter(directionInput);
  return !key || classifyPositionDirection(position)?.key === key;
}

function formatLocalIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildDateRangePresets(
  onChange: (patch: SubjectScopePatch) => void,
): ReadonlyArray<FilterDatePreset> {
  return [
    {
      id: "current-month",
      label: "Mes actual",
      onSelect: () => {
        const today = new Date();
        onChange({
          dateFrom: formatLocalIso(new Date(today.getFullYear(), today.getMonth(), 1)),
          dateTo: formatLocalIso(today),
        });
      },
    },
    {
      id: "previous-month",
      label: "Mes anterior",
      onSelect: () => {
        const today = new Date();
        const firstPrev = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        const lastPrev = new Date(today.getFullYear(), today.getMonth(), 0);
        onChange({
          dateFrom: formatLocalIso(firstPrev),
          dateTo: formatLocalIso(lastPrev),
        });
      },
    },
    {
      id: "last-30-days",
      label: "Últimos 30 días",
      onSelect: () => {
        const today = new Date();
        const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29);
        onChange({
          dateFrom: formatLocalIso(start),
          dateTo: formatLocalIso(today),
        });
      },
    },
    {
      id: "current-year",
      label: "Año en curso",
      onSelect: () => {
        const today = new Date();
        onChange({
          dateFrom: formatLocalIso(new Date(today.getFullYear(), 0, 1)),
          dateTo: formatLocalIso(today),
        });
      },
    },
  ];
}

function filterByValidity(
  items: readonly SujetoPasivoCatalogItem[],
  validity: string,
): readonly SujetoPasivoCatalogItem[] {
  if (validity === "vigentes") return items.filter((row) => row.current);
  if (validity === "no_vigentes") return items.filter((row) => !row.current);
  return items;
}

/**
 * Construye los tokens de filtro en cascada (vigencia, dirección, sujeto pasivo, cargo y rango de fechas).
 *
 * @param options - Estado actual de filtros, mutador `onChange` y banderas de visibilidad de controles.
 * @returns Arreglo de definiciones listo para pasar a `UniversalFilterBar`.
 * @example
 * ```tsx
 * const tokens = useSubjectScopeFilters({ state: filters, onChange: patchFilters });
 * ```
 */
export function useSubjectScopeFilters({
  autoLoadCatalog = true,
  dateRangeLabel = "Fecha",
  includeDateRange = true,
  includeDirection,
  includePosition = true,
  includeSubject = true,
  includeValidity = true,
  inlineCatalog,
  onChange,
  state,
}: UseSubjectScopeFiltersOptions): ReadonlyArray<FilterTokenDef> {
  const showDirection = includeDirection ?? includePosition;
  const dashboard = useOptionalDashboard();
  const [standaloneCatalog, setStandaloneCatalog] = useState<
    readonly SujetoPasivoCatalogItem[] | null
  >(null);
  const [standaloneLoading, setStandaloneLoading] = useState(false);

  const needsCatalog = showDirection || includeSubject || includePosition;
  const resolvedCatalog = inlineCatalog ?? dashboard?.filterCatalog ?? standaloneCatalog;
  const isLoading =
    needsCatalog &&
    resolvedCatalog === null &&
    !dashboard?.catalogError &&
    (!autoLoadCatalog || Boolean(dashboard?.catalogLoading || standaloneLoading));

  useEffect(() => {
    if (!needsCatalog || !autoLoadCatalog) return;
    if (inlineCatalog !== undefined) return;

    // Reutiliza el catálogo compartido de DashboardContext si está montado; de lo contrario carga uno propio.
    if (dashboard) {
      if (
        dashboard.filterCatalog === null &&
        !dashboard.catalogLoading &&
        !dashboard.catalogError
      ) {
        void dashboard.ensureFilterCatalog();
      }
      return;
    }

    if (standaloneCatalog !== null) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setStandaloneLoading(true);
      void window.lobbyControl?.dashboard
        ?.catalog?.()
        .then((res) => {
          if (!cancelled && res.ok) setStandaloneCatalog(res.data.items);
        })
        .catch(() => {
          if (!cancelled) setStandaloneCatalog([]);
        })
        .finally(() => {
          if (!cancelled) setStandaloneLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [autoLoadCatalog, dashboard, inlineCatalog, needsCatalog, standaloneCatalog]);

  const scopedCatalog = useMemo(
    () => filterByValidity(resolvedCatalog ?? [], state.validity),
    [resolvedCatalog, state.validity],
  );

  const directionOptions = useMemo<ReadonlyArray<FilterTokenSelectOption>>(
    () =>
      buildDirectionCatalogOptions(scopedCatalog.map((row) => row.position)).map((item) => ({
        value: item.value,
        label: item.label,
        hint: item.hint,
        keywords: item.keywords,
      })),
    [scopedCatalog],
  );

  const subjectOptions = useMemo<ReadonlyArray<FilterTokenSelectOption>>(() => {
    const filtered = scopedCatalog.filter((row) => {
      if (state.direction && !matchesDirection(row.position, state.direction)) return false;
      if (!state.sujetoPasivo && state.position && row.position !== state.position) return false;
      return true;
    });
    const unique = new Map<string, string>();
    for (const row of filtered) {
      if (!unique.has(row.name)) {
        unique.set(row.name, row.position);
      }
    }
    return [...unique.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], "es"))
      .map(([name, pos]) => ({
        value: name,
        label: name,
        hint: pos,
      }));
  }, [scopedCatalog, state.direction, state.sujetoPasivo, state.position]);

  const positionOptions = useMemo<ReadonlyArray<FilterTokenSelectOption>>(() => {
    const filtered = scopedCatalog.filter((row) => {
      if (state.direction && !matchesDirection(row.position, state.direction)) return false;
      if (state.sujetoPasivo && row.name !== state.sujetoPasivo) return false;
      return true;
    });
    const unique = new Set<string>();
    for (const row of filtered) {
      if (row.position) unique.add(row.position);
    }
    return [...unique]
      .sort((a, b) => a.localeCompare(b, "es"))
      .map((pos) => ({ value: pos, label: pos }));
  }, [scopedCatalog, state.direction, state.sujetoPasivo]);

  const dateRangePresets = useMemo(() => buildDateRangePresets(onChange), [onChange]);

  return useMemo(() => {
    const tokens: FilterTokenDef[] = [];

    if (includeValidity) {
      tokens.push({
        id: "validity",
        label: "Vigencia",
        activeLabel: false,
        kind: "select",
        value: state.validity,
        options: VALIDITY_OPTIONS,
        onChange: (nextVal) => {
          if (!resolvedCatalog || resolvedCatalog.length === 0) {
            onChange({ validity: nextVal });
            return;
          }
          const nextScoped = filterByValidity(resolvedCatalog, nextVal);
          // Depura filtros subordinados incompatibles para evitar combinaciones vacías tras cambiar la vigencia.
          const nextDirection =
            state.direction &&
            nextScoped.some((row) => matchesDirection(row.position, state.direction))
              ? state.direction
              : "";
          const afterDir = nextDirection
            ? nextScoped.filter((row) => matchesDirection(row.position, nextDirection))
            : nextScoped;
          const nextSubject =
            state.sujetoPasivo && afterDir.some((row) => row.name === state.sujetoPasivo)
              ? state.sujetoPasivo
              : "";
          const afterSubj = nextSubject
            ? afterDir.filter((row) => row.name === nextSubject)
            : afterDir;
          const nextPosition =
            state.position && afterSubj.some((row) => row.position === state.position)
              ? state.position
              : "";
          onChange({
            validity: nextVal,
            ...(nextDirection !== state.direction ? { direction: nextDirection } : {}),
            ...(nextSubject !== state.sujetoPasivo ? { sujetoPasivo: nextSubject } : {}),
            ...(nextPosition !== state.position ? { position: nextPosition } : {}),
          });
        },
        onClear: () => onChange({ validity: "" }),
      });
    }

    if (showDirection) {
      tokens.push({
        id: "direction",
        label: "Dirección",
        activeLabel: false,
        kind: "combobox",
        value: state.direction ?? "",
        placeholder: "Dirección, sigla o 2770...",
        options: directionOptions,
        loading: isLoading,
        onChange: (nextDirection) => {
          if (!nextDirection || !resolvedCatalog || resolvedCatalog.length === 0) {
            onChange({ direction: nextDirection });
            return;
          }
          const afterDir = scopedCatalog.filter((row) =>
            matchesDirection(row.position, nextDirection),
          );
          const nextSubject =
            state.sujetoPasivo && afterDir.some((row) => row.name === state.sujetoPasivo)
              ? state.sujetoPasivo
              : "";
          const afterSubj = nextSubject
            ? afterDir.filter((row) => row.name === nextSubject)
            : afterDir;
          const nextPosition =
            state.position && afterSubj.some((row) => row.position === state.position)
              ? state.position
              : "";
          onChange({
            direction: nextDirection,
            ...(nextSubject !== state.sujetoPasivo ? { sujetoPasivo: nextSubject } : {}),
            ...(nextPosition !== state.position ? { position: nextPosition } : {}),
          });
        },
        onClear: () => onChange({ direction: "" }),
      });
    }

    if (includeSubject) {
      tokens.push({
        id: "sujetoPasivo",
        label: "Sujeto Pasivo",
        activeLabel: false,
        kind: "combobox",
        value: state.sujetoPasivo ?? "",
        placeholder: "Elegir autoridad...",
        options: subjectOptions,
        loading: isLoading,
        onChange: (nextName) => {
          if (!nextName || !resolvedCatalog || resolvedCatalog.length === 0) {
            onChange({ sujetoPasivo: nextName });
            return;
          }
          const bySubject = scopedCatalog.filter((row) => row.name === nextName);
          const nextDirection =
            state.direction &&
            bySubject.some((row) => matchesDirection(row.position, state.direction))
              ? state.direction
              : "";
          const afterDir = nextDirection
            ? bySubject.filter((row) => matchesDirection(row.position, nextDirection))
            : bySubject;
          const nextPosition =
            state.position && afterDir.some((row) => row.position === state.position)
              ? state.position
              : "";
          onChange({
            sujetoPasivo: nextName,
            ...(nextDirection !== state.direction ? { direction: nextDirection } : {}),
            ...(nextPosition !== state.position ? { position: nextPosition } : {}),
          });
        },
        onClear: () => onChange({ sujetoPasivo: "" }),
      });
    }

    if (includePosition) {
      tokens.push({
        id: "position",
        label: "Cargo",
        activeLabel: false,
        kind: "combobox",
        value: state.position ?? "",
        placeholder: state.sujetoPasivo ? "Elegir cargo..." : "Buscar cargo...",
        options: positionOptions,
        loading: isLoading,
        onChange: (nextPos) => {
          if (!nextPos || !resolvedCatalog || resolvedCatalog.length === 0) {
            onChange({ position: nextPos });
            return;
          }
          const byPos = scopedCatalog.filter((row) => row.position === nextPos);
          const nextDirection =
            state.direction && byPos.some((row) => matchesDirection(row.position, state.direction))
              ? state.direction
              : "";
          const afterDir = nextDirection
            ? byPos.filter((row) => matchesDirection(row.position, nextDirection))
            : byPos;
          const nextSubject =
            state.sujetoPasivo && afterDir.some((row) => row.name === state.sujetoPasivo)
              ? state.sujetoPasivo
              : "";
          onChange({
            position: nextPos,
            ...(nextDirection !== state.direction ? { direction: nextDirection } : {}),
            ...(nextSubject !== state.sujetoPasivo ? { sujetoPasivo: nextSubject } : {}),
          });
        },
        onClear: () => onChange({ position: "" }),
      });
    }

    if (includeDateRange) {
      tokens.push({
        id: "dateFrom",
        label: `${dateRangeLabel} Desde`,
        activeLabel: "Desde",
        kind: "date",
        value: state.dateFrom,
        maxDate: state.dateTo || undefined,
        datePresets: dateRangePresets,
        onChange: (nextFrom) => {
          // Descarta selecciones que invertirían el rango respecto a la fecha de término vigente.
          if (nextFrom && state.dateTo && nextFrom > state.dateTo) return;
          onChange({ dateFrom: nextFrom });
        },
        onClear: () => onChange({ dateFrom: "" }),
      });
      tokens.push({
        id: "dateTo",
        label: `${dateRangeLabel} Hasta`,
        activeLabel: "Hasta",
        kind: "date",
        value: state.dateTo,
        minDate: state.dateFrom || undefined,
        datePresets: dateRangePresets,
        onChange: (nextTo) => {
          if (nextTo && state.dateFrom && nextTo < state.dateFrom) return;
          onChange({ dateTo: nextTo });
        },
        onClear: () => onChange({ dateTo: "" }),
      });
    }

    return tokens;
  }, [
    dateRangeLabel,
    dateRangePresets,
    directionOptions,
    includeDateRange,
    includePosition,
    includeSubject,
    includeValidity,
    isLoading,
    onChange,
    positionOptions,
    resolvedCatalog,
    scopedCatalog,
    showDirection,
    state.dateFrom,
    state.dateTo,
    state.direction,
    state.sujetoPasivo,
    state.position,
    state.validity,
    subjectOptions,
  ]);
}
