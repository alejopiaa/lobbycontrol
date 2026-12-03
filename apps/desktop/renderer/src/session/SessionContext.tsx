import {
  ApplicationError,
  SessionApplicationService,
  type SessionGateway,
} from "@lobbycontrol/application";
import type {
  ActiveRepresentation,
  IdentityDirectoryStatus,
  SessionView,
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

/** Estados posibles del ciclo de autenticación en el cliente. */
export type SessionStatus = "loading" | "anonymous" | "authenticating" | "authenticated";

interface SessionContextValue {
  readonly status: SessionStatus;
  readonly session: SessionView | null;
  readonly directory: IdentityDirectoryStatus | null;
  readonly representations: readonly ActiveRepresentation[];
  readonly error: ApplicationError | null;
  readonly login: () => Promise<void>;
  readonly cancelLogin: () => Promise<void>;
  readonly logout: () => Promise<void>;
  readonly retry: () => Promise<void>;
  readonly switchRepresentation: (target: ActiveRepresentation | null) => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function defaultService(): SessionApplicationService {
  const gateway: SessionGateway = {
    ...window.lobbyControl.auth,
    cancel: window.lobbyControl.operation.cancel,
  };
  return new SessionApplicationService(gateway);
}

function publicFailure(caught: unknown, fallbackCode: string, fallbackMessage: string) {
  return caught instanceof ApplicationError
    ? caught
    : new ApplicationError(fallbackCode, fallbackMessage, true, crypto.randomUUID());
}

/**
 * Proveedor de contexto que gestiona arranque de sesión, inicio SSO, renovación y representaciones.
 *
 * @param props - Árbol hijo y servicio opcional inyectado para pruebas.
 * @param props.children - Contenido autenticado o protegido por el contexto.
 * @param props.service - Servicio de aplicación opcional en reemplazo del gateway IPC.
 */
export function SessionProvider({
  children,
  service: suppliedService,
}: {
  readonly children: ReactNode;
  readonly service?: SessionApplicationService | undefined;
}) {
  const service = useMemo(() => suppliedService ?? defaultService(), [suppliedService]);
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [session, setSession] = useState<SessionView | null>(null);
  const [directory, setDirectory] = useState<IdentityDirectoryStatus | null>(null);
  const [representations, setRepresentations] = useState<readonly ActiveRepresentation[]>([]);
  const [error, setError] = useState<ApplicationError | null>(null);
  const activeLogin = useRef<string | null>(null);

  const loadRepresentations = useCallback(
    async (current: SessionView | null) => {
      if (!current) {
        setRepresentations([]);
        return;
      }
      try {
        setRepresentations(await service.listRepresentations());
      } catch {
        setRepresentations([]);
      }
    },
    [service],
  );

  const retry = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      const bootstrapped = await service.bootstrap();
      setDirectory(bootstrapped.directory);
      setSession(bootstrapped.session);
      setStatus(bootstrapped.session ? "authenticated" : "anonymous");
      await loadRepresentations(bootstrapped.session);
    } catch (caught) {
      setSession(null);
      setRepresentations([]);
      setStatus("anonymous");
      setError(
        publicFailure(caught, "APP_BOOTSTRAP_FAILED", "No fue posible iniciar la aplicación."),
      );
    }
  }, [loadRepresentations, service]);

  useEffect(() => {
    // Difiere el arranque inicial fuera del cuerpo del efecto para evitar actualizaciones en cascada.
    const bootstrapTimer = window.setTimeout(() => void retry(), 0);
    return () => window.clearTimeout(bootstrapTimer);
  }, [retry]);

  const login = useCallback(async () => {
    const requestId = crypto.randomUUID();
    activeLogin.current = requestId;
    setStatus("authenticating");
    setError(null);
    try {
      const authenticated = await service.login(requestId);
      // Ignora resultados tardíos si el usuario canceló o inició otro flujo paralelo.
      if (activeLogin.current !== requestId) return;
      activeLogin.current = null;
      setDirectory({ initialized: true, state: "ready" });
      setSession(authenticated);
      setStatus("authenticated");
      await loadRepresentations(authenticated);
    } catch (caught) {
      if (activeLogin.current !== requestId) return;
      activeLogin.current = null;
      setSession(null);
      setStatus("anonymous");
      if (!(caught instanceof ApplicationError && caught.code === "AUTH_CANCELLED")) {
        setError(publicFailure(caught, "AUTH_FAILED", "No fue posible iniciar sesión."));
      }
    }
  }, [loadRepresentations, service]);

  const cancelLogin = useCallback(async () => {
    const requestId = activeLogin.current;
    if (!requestId) return;
    activeLogin.current = null;
    setStatus("anonymous");
    setError(null);
    try {
      await service.cancelLogin(requestId);
    } catch (caught) {
      if (caught instanceof ApplicationError && caught.code !== "OPERATION_ALREADY_FINISHED") {
        setError(caught);
      }
    }
  }, [service]);

  const logout = useCallback(async () => {
    activeLogin.current = null;
    setError(null);
    try {
      await service.logout();
    } catch (caught) {
      setError(publicFailure(caught, "AUTH_LOGOUT_FAILED", "No fue posible cerrar la sesión."));
    } finally {
      setSession(null);
      setRepresentations([]);
      setStatus("anonymous");
    }
  }, [service]);

  const switchRepresentation = useCallback(
    async (target: ActiveRepresentation | null) => {
      try {
        setSession(await service.switchRepresentation(target));
      } catch (caught) {
        setError(
          publicFailure(
            caught,
            "AUTH_REPRESENTATION_FAILED",
            "No fue posible cambiar la representación.",
          ),
        );
      }
    },
    [service],
  );

  useEffect(() => {
    if (!session || status !== "authenticated") return undefined;
    // Programa la extensión de sesión 5 minutos antes de expirar para evitar cortes durante el trabajo activo.
    const refreshAt = Date.parse(session.expiresAt) - Date.now() - 5 * 60_000;
    const timer = window.setTimeout(
      () => {
        void service
          .extend(session)
          .then(setSession)
          .catch((caught: unknown) => {
            if (caught instanceof ApplicationError && caught.code === "AUTH_REAUTH_REQUIRED") {
              setSession(null);
              setRepresentations([]);
              setStatus("anonymous");
              setError(caught);
            }
          });
      },
      Math.max(1_000, refreshAt),
    );
    return () => window.clearTimeout(timer);
  }, [service, session, status]);

  const value = useMemo(
    () => ({
      status,
      session,
      directory,
      representations,
      error,
      login,
      cancelLogin,
      logout,
      retry,
      switchRepresentation,
    }),
    [
      cancelLogin,
      directory,
      error,
      login,
      logout,
      representations,
      retry,
      session,
      status,
      switchRepresentation,
    ],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/**
 * Hook para acceder al estado de sesión actual y sus acciones de autenticación.
 *
 * @returns Estado de sesión, directorio, representaciones y comandos de ciclo de vida.
 * @example
 * ```tsx
 * const { session, switchRepresentation } = useSession();
 * ```
 */
// El hook y su provider comparten este módulo para conservar un único contexto de sesión.
// eslint-disable-next-line react-refresh/only-export-components
export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession debe usarse dentro de SessionProvider.");
  return value;
}
