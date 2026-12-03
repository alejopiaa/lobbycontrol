import { RouterProvider } from "react-router-dom";
import { ThemeProvider, Toaster, TooltipProvider } from "@lobbycontrol/ui";
import type { ReactNode } from "react";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { DashboardProvider } from "../dashboard/DashboardContext";
import { RootErrorBoundary } from "./RootErrorBoundary";
import { appRouter } from "./router";

/**
 * Proveedores globales de interfaz (tema, tooltips y notificaciones toast).
 *
 * @param props - Propiedades del contenedor raíz de UI.
 * @param props.children - Árbol de componentes protegido por los proveedores globales.
 */
export function AppProviders({ children }: { readonly children: ReactNode }) {
  return (
    <ThemeProvider>
      <TooltipProvider>
        {children}
        <Toaster />
      </TooltipProvider>
    </ThemeProvider>
  );
}

/**
 * Raíz de la aplicación React: encadena proveedores globales, límite de errores, contexto de sesión,
 * gate de autenticación, caché de dashboard y el enrutador principal.
 */
export function App() {
  return (
    <AppProviders>
      <RootErrorBoundary>
        <SessionProvider>
          <SessionGate>
            <DashboardProvider>
              <RouterProvider router={appRouter} />
            </DashboardProvider>
          </SessionGate>
        </SessionProvider>
      </RootErrorBoundary>
    </AppProviders>
  );
}
