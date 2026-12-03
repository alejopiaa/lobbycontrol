import { Component, type ErrorInfo, type ReactNode } from "react";

interface RootErrorBoundaryProps {
  readonly children: ReactNode;
}

interface RootErrorBoundaryState {
  readonly failed: boolean;
}

export class RootErrorBoundary extends Component<RootErrorBoundaryProps, RootErrorBoundaryState> {
  public override state: RootErrorBoundaryState = { failed: false };

  public static getDerivedStateFromError(): RootErrorBoundaryState {
    return { failed: true };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[renderer] Error no recuperable.", {
      error,
      componentStack: info.componentStack,
    });
  }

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
