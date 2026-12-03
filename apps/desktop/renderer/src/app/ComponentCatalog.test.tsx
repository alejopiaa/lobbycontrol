import axe from "axe-core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AppProviders } from "./App";
import { ComponentCatalog } from "./ComponentCatalog";

describe("catálogo del sistema visual", () => {
  it("no contiene violaciones automáticas de accesibilidad", async () => {
    const { container } = render(
      <AppProviders>
        <ComponentCatalog />
      </AppProviders>,
    );
    const results = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });

  it("expone nombres accesibles y validación anunciada", async () => {
    const user = userEvent.setup();
    render(
      <AppProviders>
        <ComponentCatalog />
      </AppProviders>,
    );
    const email = screen.getByRole("textbox", { name: "Correo" });
    await user.click(screen.getByRole("button", { name: "Validar formulario" }));
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(await screen.findByRole("alert")).toHaveTextContent("Ingresa un correo válido");
  });

  it("abre el diálogo, mueve el foco y lo cierra con Escape", async () => {
    const user = userEvent.setup();
    render(
      <AppProviders>
        <ComponentCatalog />
      </AppProviders>,
    );
    const trigger = screen.getByRole("button", { name: "Abrir diálogo" });
    await user.click(trigger);
    expect(screen.getByRole("dialog", { name: "Confirmación" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirmar" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Confirmación" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
