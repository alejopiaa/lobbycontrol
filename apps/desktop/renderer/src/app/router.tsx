import { createHashRouter, type RouteObject } from "react-router-dom";
import { HomePage } from "./HomePage";
import { NotFoundPage } from "./NotFoundPage";
import { RouteErrorFallback } from "./RouteErrorFallback";
import { ShellLayout } from "./ShellLayout";

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <ShellLayout />,
    errorElement: <RouteErrorFallback fullscreen />,
    children: [
      {
        errorElement: <RouteErrorFallback />,
        children: [
          { index: true, element: <HomePage /> },
          {
            path: "solicitudes",
            lazy: async () => {
              const { SolicitudesShellPage } = await import("../solicitudes/SolicitudesShellPage");
              return { Component: SolicitudesShellPage };
            },
          },
          {
            path: "publicadas",
            lazy: async () => {
              const { SolicitudesShellPage } = await import("../solicitudes/SolicitudesShellPage");
              return {
                Component: () => <SolicitudesShellPage defaultTab="publicadas" />,
              };
            },
          },
          {
            path: "calendario",
            lazy: async () => {
              const { CalendarPage } = await import("../calendar/CalendarPage");
              return { Component: CalendarPage };
            },
          },
          {
            path: "viajes",
            lazy: async () => {
              const { ViajesPage } = await import("../viajes/ViajesPage");
              return { Component: ViajesPage };
            },
          },
          {
            path: "donativos",
            lazy: async () => {
              const { DonativosPage } = await import("../donativos/DonativosPage");
              return { Component: DonativosPage };
            },
          },
          {
            path: "alertas",
            lazy: async () => {
              const { AlertsPage } = await import("../alerts/AlertsPage");
              return { Component: AlertsPage };
            },
          },
          {
            path: "reportes",
            lazy: async () => {
              const { ReportsPage } = await import("../reports/ReportsPage");
              return { Component: ReportsPage };
            },
          },
          {
            path: "sujetos-pasivos",
            lazy: async () => {
              const { SujetosPasivosPage } = await import("../sujetos-pasivos/SujetosPasivosPage");
              return { Component: SujetosPasivosPage };
            },
          },
          {
            path: "helpdesk",
            lazy: async () => {
              const { HelpdeskPage } = await import("../helpdesk/HelpdeskPage");
              return { Component: HelpdeskPage };
            },
          },
          {
            path: "administracion",
            lazy: async () => {
              const { AdminReadPage } = await import("../admin/AdminReadPage");
              return { Component: AdminReadPage };
            },
          },
          {
            path: "componentes",
            lazy: async () => {
              const { ComponentCatalog } = await import("./ComponentCatalog");
              return { Component: ComponentCatalog };
            },
          },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const appRouter = createHashRouter(routes);
