import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "./App";
import { RouteErrorFallback } from "./RouteErrorFallback";

function BrokenRoute(): null {
  throw new Error("Failed to fetch dynamically imported module");
}

function GenericBrokenRoute(): null {
  throw new Error("Fallo inesperado en componente");
}

describe("RouteErrorFallback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("muestra mensaje claro cuando falla un módulo actualizado y ejecuta recarga o vuelta al inicio", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onReload = vi.fn();
    const user = userEvent.setup();

    const router = createMemoryRouter(
      [
        {
          path: "/",
          element: <div>Escritorio listo</div>,
        },
        {
          path: "/rota",
          element: <BrokenRoute />,
          errorElement: <RouteErrorFallback onReload={onReload} />,
        },
      ],
      { initialEntries: ["/rota"] },
    );

    render(
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(await screen.findByText("La vista se actualizó")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Recargar vista" }));
    expect(onReload).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Volver a Escritorio" }));
    expect(await screen.findByText("Escritorio listo")).toBeVisible();
  });

  it("muestra fallback genérico en español con detalle técnico colapsable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const router = createMemoryRouter(
      [
        {
          path: "/error",
          element: <GenericBrokenRoute />,
          errorElement: <RouteErrorFallback fullscreen />,
        },
      ],
      { initialEntries: ["/error"] },
    );

    render(
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(await screen.findByText("No se pudo mostrar esta vista")).toBeVisible();
    expect(screen.getByText("Detalle técnico")).toBeVisible();
    expect(screen.getByText("Fallo inesperado en componente")).toBeInTheDocument();
  });
});
