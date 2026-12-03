import { Component, type ErrorInfo, type ReactNode } from "react";

interface RootErrorBoundaryProps {
  readonly children: ReactNode;
}

interface RootErrorBoundaryState {
  readonly failed: boolean;
}

/** Límite global de errores de renderizado en React para evitar pantallas en blanco ante fallos no controlados. */
export class RootErrorBoundary extends Component<RootErrorBoundaryProps, RootErrorBoundaryState> {
  public override state: RootErrorBoundaryState = { failed: false };

  /**
   * Activa el estado de fallo para reemplazar el árbol caído por la pantalla de contingencia.
   *
   * @returns Nuevo estado con `failed: true`.
   */
  public static getDerivedStateFromError(): RootErrorBoundaryState {
    return { failed: true };
  }

  /**
   * Registra en consola el error capturado junto a la pila de componentes de React.
   *
   * @param error - Excepción lanzada durante el renderizado o ciclo de vida.
   * @param info - Metadatos con la pila de componentes donde ocurrió el fallo.
   */
  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[renderer] Error no recuperable.", {
      error,
      componentStack: info.componentStack,
    });
  }

  /**
   * Renderiza el árbol normal o la tarjeta de alerta irrecuperable cuando `state.failed` es `true`.
   *
   * @returns Contenido de contingencia o los hijos protegidos.
   */
  public override render(): ReactNode {
    if (this.state.failed) {
      return (
        <main className="grid min-h-screen place-items-center p-8" role="alert">
          <section className="max-w-lg rounded-xl border border-border bg-surface p-8 shadow-sm">
            <h1 className="text-xl font-semibold">No se pudo mostrar la aplicación</h1>
            <p className="mt-2 text-muted-foreground">Cierra LobbyControl y vuelve a intentarlo.</p>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
