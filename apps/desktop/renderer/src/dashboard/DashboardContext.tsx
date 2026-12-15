import {
  ApplicationError,
  DashboardApplicationService,
  type DashboardGateway,
} from "@lobbycontrol/application";
import type {
  DashboardAnalytics,
  DashboardAnalyticsInput,
  DashboardSummary,
  SujetoPasivoCatalogItem,
} from "@lobbycontrol/contracts";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSession } from "../session/SessionContext";

interface DashboardContextValue {
  readonly loading: boolean;
  readonly summary: DashboardSummary | null;
  readonly error: ApplicationError | null;
  readonly reload: () => Promise<void>;
  readonly loadAnalytics: (input: DashboardAnalyticsInput) => Promise<DashboardAnalytics>;
  readonly filterCatalog: readonly SujetoPasivoCatalogItem[] | null;
  readonly catalogLoading: boolean;
  readonly catalogError: string | null;
  readonly syncFilterCatalog: (items: readonly SujetoPasivoCatalogItem[]) => void;
  readonly ensureFilterCatalog: () => Promise<void>;
}

const DashboardContext = createContext<DashboardContextValue | null>(null);

function defaultService(): DashboardApplicationService {
  const gateway: DashboardGateway = window.lobbyControl.dashboard;
  return new DashboardApplicationService(gateway);
}

function publicFailure(caught: unknown): ApplicationError {
  return caught instanceof ApplicationError
    ? caught
    : new ApplicationError(
        "DASHBOARD_UNAVAILABLE",
        "No fue posible cargar el resumen del escritorio.",
        true,
        crypto.randomUUID(),
      );
}

/**
 * Proveedor global del resumen de escritorio, analítica y catálogo de filtros compartido entre módulos.
 *
 * @param props - Propiedades del proveedor de contexto.
 * @param props.children - Subárbol que consume `useDashboard` o `useOptionalDashboard`.
 * @param props.service - Servicio de dashboard inyectable para pruebas unitarias.
 */
export function DashboardProvider({
  children,
  service: suppliedService,
}: {
  readonly children: ReactNode;
  readonly service?: DashboardApplicationService | undefined;
}) {
  const { session } = useSession();
  const service = useMemo(() => suppliedService ?? defaultService(), [suppliedService]);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<ApplicationError | null>(null);
  const [filterCatalog, setFilterCatalog] = useState<readonly SujetoPasivoCatalogItem[] | null>(
    null,
  );
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const catalogPromiseRef = useRef<Promise<void> | null>(null);
  const summaryVersionRef = useRef(0);
  const catalogVersionRef = useRef(0);

  const reload = useCallback(async () => {
    const summaryVersion = ++summaryVersionRef.current;
    catalogVersionRef.current += 1;
    setLoading(true);
    setError(null);
    setFilterCatalog(null);
    setCatalogError(null);
    setCatalogLoading(false);
    catalogPromiseRef.current = null;
    try {
      const nextSummary = await service.loadSummary();
      if (summaryVersionRef.current !== summaryVersion) return;
      setSummary(nextSummary);
    } catch (caught) {
      if (summaryVersionRef.current !== summaryVersion) return;
      setSummary(null);
      setError(publicFailure(caught));
    } finally {
      if (summaryVersionRef.current === summaryVersion) {
        setLoading(false);
      }
    }
  }, [service]);

  // Difiere la recarga un tick para evitar ejecutar IPC síncronamente dentro del ciclo de render al cambiar de perfil.
  useEffect(() => {
    const reloadTimer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(reloadTimer);
  }, [reload, session?.representation?.rut]);

  const loadAnalytics = useCallback(
    (input: DashboardAnalyticsInput) => service.loadAnalytics(input),
    [service],
  );

  const syncFilterCatalog = useCallback((items: readonly SujetoPasivoCatalogItem[]) => {
    catalogVersionRef.current += 1;
    catalogPromiseRef.current = null;
    setFilterCatalog(items);
    setCatalogError(null);
    setCatalogLoading(false);
  }, []);

  const ensureFilterCatalog = useCallback(async () => {
    if (filterCatalog !== null) return;
    // Reutiliza la promesa en vuelo para evitar solicitudes duplicadas desde múltiples filtros simultáneos.
    if (catalogPromiseRef.current) return catalogPromiseRef.current;

    const catalogVersion = catalogVersionRef.current;
    setCatalogLoading(true);
    setCatalogError(null);
    const task = service
      .loadCatalog()
      .then((res) => {
        if (catalogVersionRef.current !== catalogVersion) return;
        setFilterCatalog(res.items);
      })
      .catch((caught) => {
        if (catalogVersionRef.current !== catalogVersion) return;
        const message =
          caught instanceof Error && caught.message
            ? caught.message
            : "No fue posible cargar el catálogo de filtros.";
        setCatalogError(message);
      })
      .finally(() => {
        if (catalogVersionRef.current === catalogVersion) {
          setCatalogLoading(false);
          catalogPromiseRef.current = null;
        }
      });
    catalogPromiseRef.current = task;
    return task;
  }, [filterCatalog, service]);

  const value = useMemo(
    () => ({
      loading,
      summary,
      error,
      reload,
      loadAnalytics,
      filterCatalog,
      catalogLoading,
      catalogError,
      syncFilterCatalog,
      ensureFilterCatalog,
    }),
    [
      catalogError,
      catalogLoading,
      ensureFilterCatalog,
      error,
      filterCatalog,
      loadAnalytics,
      loading,
      reload,
      summary,
      syncFilterCatalog,
    ],
  );
  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}

/**
 * Hook que accede al contexto obligatorio del escritorio (`summary`, analítica y catálogo de filtros).
 *
 * @returns Estado y acciones del escritorio provistos por `DashboardProvider`.
 * @throws Si se invoca fuera de un `DashboardProvider`.
 *
 * @example
 * ```tsx
 * const { summary, reload } = useDashboard();
 * ```
 */
// El hook comparte el módulo con su provider para usar exactamente el mismo contexto.
// eslint-disable-next-line react-refresh/only-export-components
export function useDashboard(): DashboardContextValue {
  const value = useContext(DashboardContext);
  if (!value) throw new Error("useDashboard debe usarse dentro de DashboardProvider.");
  return value;
}

/**
 * Variante segura de `useDashboard` que devuelve `null` si el componente se renderiza fuera del proveedor.
 *
 * @returns Contexto del escritorio o `null` cuando no hay proveedor ancestro.
 *
 * @example
 * ```tsx
 * const dashboard = useOptionalDashboard();
 * ```
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useOptionalDashboard(): DashboardContextValue | null {
  return useContext(DashboardContext);
}
