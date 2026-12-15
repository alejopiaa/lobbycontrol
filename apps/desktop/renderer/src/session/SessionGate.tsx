import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  LoadingState,
  ThemeToggle,
} from "@lobbycontrol/ui";
import type { ReactNode } from "react";
import logoSecum from "../assets/logo_secum.png";
import { useSession } from "./SessionContext";

/**
 * Compuerta de sesión que renderiza estados de carga, error de directorio o inicio de sesión antes de montar la app.
 *
 * @param props - Propiedades de la compuerta.
 * @param props.children - Rutas protegidas que solo se montan con sesión activa.
 */
export function SessionGate({ children }: { readonly children: ReactNode }) {
  const { cancelLogin, directory, error, login, retry, session, status } = useSession();

  if (status === "loading") {
    return (
      <main className="grid min-h-screen place-items-center p-6">
        <LoadingState
          description="Comprobando sesión y directorio local."
          title="Iniciando LobbyControl"
        />
      </main>
    );
  }

  if (directory?.state === "error") {
    return (
      <main className="grid min-h-screen place-items-center p-6">
        <ErrorState
          action={
            <Button onClick={() => void retry()} variant="secondary">
              Reintentar
            </Button>
          }
          description={
            error?.message ??
            "El directorio de usuarios local no está disponible o requiere sincronización."
          }
          title="Directorio no disponible"
        />
      </main>
    );
  }

  if (status === "authenticating") {
    return (
      <main className="grid min-h-screen place-items-center p-6">
        <div className="grid gap-4">
          <LoadingState
            description="Completa el acceso en la ventana de Microsoft."
            title="Iniciando sesión"
          />
          <Button onClick={() => void cancelLogin()} variant="secondary">
            Cancelar
          </Button>
        </div>
      </main>
    );
  }

  if (status !== "authenticated" || !session) {
    return (
      <main className="relative grid min-h-screen place-items-center bg-background p-6">
        <div className="absolute right-6 top-6">
          <ThemeToggle />
        </div>
        <Card className="w-full max-w-md">
          <CardHeader className="items-center text-center">
            <img
              alt="Logo institucional"
              className="mb-2 h-12 w-auto object-contain dark:brightness-0 dark:invert"
              src={logoSecum}
            />
            <CardTitle>Iniciar sesión</CardTitle>
            <CardDescription>
              LobbyControl abrirá una ventana segura de Microsoft. La aplicación nunca recibe tu
              contraseña.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {directory?.state === "missing" ? (
              <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                Primer inicio en este equipo: al iniciar sesión con Microsoft se descargarán
                automáticamente las bases verificadas desde SharePoint.
              </div>
            ) : null}
            {error ? (
              <div
                className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-strong"
                role="alert"
              >
                {error.message}
                <span className="sr-only"> Código de seguimiento {error.correlationId}</span>
              </div>
            ) : null}
            <Button onClick={() => void login()}>Continuar con Microsoft</Button>
            {error?.retryable ? (
              <Button onClick={() => void retry()} variant="secondary">
                Comprobar nuevamente
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </main>
    );
  }

  return children;
}
