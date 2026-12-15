import { Button, ErrorState } from "@lobbycontrol/ui";
import { RotateCw } from "lucide-react";
import { useEffect } from "react";
import { isRouteErrorResponse, useNavigate, useRouteError } from "react-router-dom";

function describeRouteError(caught: unknown): {
  readonly description: string;
  readonly detail: string | null;
  readonly title: string;
} {
  if (isRouteErrorResponse(caught)) {
    return {
      title: `No se pudo abrir la vista (${caught.status})`,
      description:
        caught.status === 404
          ? "La sección solicitada no está disponible o cambió de ruta."
          : "Ocurrió un problema al resolver esta ruta de la aplicación.",
      detail:
        typeof caught.data === "string" && caught.data ? caught.data : caught.statusText || null,
    };
  }

  const rawMessage = caught instanceof Error ? caught.message : "";
  // Identifica fallos de carga de módulos diferidos tras recompilaciones o actualizaciones en caliente.
  const isChunkFailure =
    /dynamically imported module|failed to fetch|chunkloaderror|loading chunk/i.test(rawMessage);

  if (isChunkFailure) {
    return {
      title: "La vista se actualizó",
      description:
        "El módulo cambió mientras la aplicación estaba abierta. Recarga la vista para continuar.",
      detail: rawMessage || null,
    };
  }

  return {
    title: "No se pudo mostrar esta vista",
    description:
      "Ocurrió un error inesperado al cargar esta sección. Puedes recargar la vista o volver al escritorio.",
    detail: rawMessage || null,
  };
}

/**
 * Vista de contingencia para errores de ruta en React Router con detalle técnico colapsable.
 *
 * @param props - Propiedades de presentación y recuperación.
 * @param props.fullscreen - Si es `true`, centra la tarjeta a pantalla completa (errores fuera del shell).
 * @param props.onReload - Acción ejecutada al pulsar "Recargar vista".
 */
export function RouteErrorFallback({
  fullscreen = false,
  onReload = () => window.location.reload(),
}: {
  readonly fullscreen?: boolean | undefined;
  readonly onReload?: (() => void) | undefined;
}) {
  const error = useRouteError();
  const navigate = useNavigate();
  const info = describeRouteError(error);

  useEffect(() => {
    console.error("[router] Error al renderizar ruta.", error);
  }, [error]);

  const content = (
    <div className="lc-view-enter space-y-4">
      <ErrorState
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button onClick={onReload} size="sm">
              <RotateCw aria-hidden="true" className="mr-1.5 size-3.5" />
              Recargar vista
            </Button>
            {!fullscreen ? (
              <Button onClick={() => void navigate("/")} size="sm" variant="secondary">
                Volver a Escritorio
              </Button>
            ) : null}
          </div>
        }
        description={info.description}
        title={info.title}
      />

      {info.detail ? (
        <details className="mx-auto max-w-xl rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer font-mono select-none hover:text-foreground">
            Detalle técnico
          </summary>
          <pre className="mt-2 overflow-x-hidden whitespace-pre-wrap break-words font-mono text-xs text-foreground">
            {info.detail}
          </pre>
        </details>
      ) : null}
    </div>
  );

  if (fullscreen) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-8">{content}</main>
    );
  }

  return <div className="mx-auto max-w-3xl py-6">{content}</div>;
}
