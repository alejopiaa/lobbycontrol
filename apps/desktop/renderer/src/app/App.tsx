import { RouterProvider } from "react-router-dom";
import { ThemeProvider, Toaster, TooltipProvider } from "@lobbycontrol/ui";
import type { ReactNode } from "react";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { DashboardProvider } from "../dashboard/DashboardContext";
import { RootErrorBoundary } from "./RootErrorBoundary";
import { appRouter } from "./router";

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
