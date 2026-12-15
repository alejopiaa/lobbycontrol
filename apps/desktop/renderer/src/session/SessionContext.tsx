import {
  ApplicationError,
  SessionApplicationService,
  subscribeSessionExpired,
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
import { clearPersistedQueryFilters } from "../shared/use-query-filters";

/** Estados posibles del ciclo de autenticación en el cliente. */
export type SessionStatus = "loading" | "anonymous" | "authenticating" | "authenticated";

interface SessionContextValue {
  readonly status: SessionStatus;
  readonly session: SessionView | null;
  readonly directory: IdentityDirectoryStatus | null;
  readonly representations: readonly ActiveRepresentation[];
  readonly error: ApplicationError | null;
  readonly reauthPromptError: ApplicationError | null;
  readonly login: () => Promise<void>;
  readonly cancelLogin: () => Promise<void>;
  readonly logout: () => Promise<void>;
  readonly retry: () => Promise<void>;
  readonly dismissReauthPrompt: () => void;
  readonly reauthenticate: () => Promise<void>;
  readonly switchRepresentation: (target: ActiveRepresentation | null) => Promise<boolean>;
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
  const [reauthPromptError, setReauthPromptError] = useState<ApplicationError | null>(null);
  const activeLogin = useRef<string | null>(null);
  const bootstrapVersion = useRef(0);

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
    const version = ++bootstrapVersion.current;
    setStatus("loading");
    setError(null);
    setReauthPromptError(null);
    try {
      const bootstrapped = await service.bootstrap();
      if (bootstrapVersion.current !== version) return;
      setDirectory(bootstrapped.directory);
      setSession(bootstrapped.session);
      setStatus(bootstrapped.session ? "authenticated" : "anonymous");
      await loadRepresentations(bootstrapped.session);
    } catch (caught) {
      if (bootstrapVersion.current !== version) return;
      setDirectory(null);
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
    setReauthPromptError(null);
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
    setReauthPromptError(null);
    clearPersistedQueryFilters();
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

  const dismissReauthPrompt = useCallback(() => {
    setReauthPromptError(null);
  }, []);

  const reauthenticate = useCallback(async () => {
    setReauthPromptError(null);
    clearPersistedQueryFilters();
    await service.logout().catch(() => undefined);
    setSession(null);
    setRepresentations([]);
    await login();
  }, [login, service]);

  const switchRepresentation = useCallback(
    async (target: ActiveRepresentation | null): Promise<boolean> => {
      setError(null);
      try {
        setSession(await service.switchRepresentation(target));
        clearPersistedQueryFilters();
        return true;
      } catch (caught) {
        setError(
          publicFailure(
            caught,
            "AUTH_REPRESENTATION_FAILED",
            "No fue posible cambiar la representación.",
          ),
        );
        return false;
      }
    },
    [service],
  );

  useEffect(() => {
    if (!session || status !== "authenticated") return undefined;
    let active = true;
    let timer: number | null = null;
    const expiresAtMs = Date.parse(session.expiresAt);
    if (!Number.isFinite(expiresAtMs)) return undefined;

    const maxTimeoutMs = 2_147_483_647;
    const schedule = (delayMs: number) => {
      if (!active) return;
      const boundedDelay = Math.min(Math.max(1_000, delayMs), maxTimeoutMs);
      timer = window.setTimeout(() => {
        if (!active) return;
        void service
          .extend(session)
          .then((nextSession) => {
            if (!active) return;
            setSession(nextSession);
          })
          .catch((caught: unknown) => {
            if (!active) return;
            if (caught instanceof ApplicationError && caught.code === "AUTH_REAUTH_REQUIRED") {
              clearPersistedQueryFilters();
              setReauthPromptError(null);
              setSession(null);
              setRepresentations([]);
              setStatus("anonymous");
              setError(caught);
              return;
            }
            // Reprograma la extensión tras fallos transitorios de red mientras siga vigente la sesión actual.
            schedule(60_000);
          });
      }, boundedDelay);
    };

    // Programa la extensión de sesión 5 minutos antes de expirar para evitar cortes durante el trabajo activo.
    schedule(expiresAtMs - Date.now() - 5 * 60_000);
    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [service, session, status]);

  useEffect(() => {
    if (status !== "authenticated") return undefined;
    return subscribeSessionExpired((caught) => {
      setReauthPromptError(caught);
    });
  }, [status]);

  const value = useMemo(
    () => ({
      status,
      session,
      directory,
      representations,
      error,
      reauthPromptError,
      login,
      cancelLogin,
      logout,
      retry,
      dismissReauthPrompt,
      reauthenticate,
      switchRepresentation,
    }),
    [
      cancelLogin,
      directory,
      dismissReauthPrompt,
      error,
      login,
      logout,
      reauthPromptError,
      reauthenticate,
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
