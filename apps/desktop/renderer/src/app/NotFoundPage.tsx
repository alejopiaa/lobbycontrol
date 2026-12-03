import { EmptyState, UniversalPageLayout } from "@lobbycontrol/ui";
import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <UniversalPageLayout title="Ruta no encontrada">
      <div className="pt-6">
        <EmptyState
          description="La ruta solicitada no existe dentro de esta versión de LobbyControl."
          title="Sección no disponible"
        />
        <div className="mt-4 text-center text-xs">
          <Link className="font-mono font-medium text-primary underline" to="/">
            Volver al inicio →
          </Link>
        </div>
      </div>
    </UniversalPageLayout>
  );
}
