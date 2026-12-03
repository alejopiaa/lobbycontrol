import { UniversalFilterBar, type FilterTokenDef } from "@lobbycontrol/ui";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

function buildTokens(overrides: Partial<Record<string, string>> = {}): FilterTokenDef[] {
  const specs: Array<{ id: string; label: string; kind?: FilterTokenDef["kind"] }> = [
    { id: "vigencia", label: "Vigencia" },
    { id: "direction", label: "Dirección" },
    { id: "subject", label: "Sujeto Pasivo" },
    { id: "position", label: "Cargo" },
    { id: "dateFrom", label: "Fecha Desde", kind: "date" },
    { id: "dateTo", label: "Fecha Hasta", kind: "date" },
    { id: "status", label: "Estado" },
    { id: "compliance", label: "Plazo" },
  ];
  return specs.map((spec) => ({
    id: spec.id,
    label: spec.label,
    kind: spec.kind ?? "select",
    value: overrides[spec.id] ?? "",
    options:
      spec.kind === "date"
        ? undefined
        : [
            { value: "opt1", label: "Opción Uno" },
            { value: "opt2", label: "Opción Dos" },
          ],
    onChange: vi.fn(),
    onClear: vi.fn(),
  }));
}

describe("UniversalFilterBar", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("mantiene altura fija de 2 filas en vistas multifiltro e integra el botón de limpiar dentro del chip activo", () => {
    const tokens = buildTokens({ vigencia: "opt1" });
    const { container } = render(
      <UniversalFilterBar
        onClearAll={vi.fn()}
        onSearchChange={vi.fn()}
        searchValue=""
        tokens={tokens}
        totalCount={12}
      />,
    );

    expect(screen.getByRole("button", { name: "+ Fecha Desde" })).toBeVisible();
    expect(screen.getByRole("button", { name: "+ Fecha Hasta" })).toBeVisible();

    const activeTrigger = screen.getByRole("button", { name: "Vigencia: Opción Uno" });
    const clearBtn = screen.getByRole("button", { name: "Quitar filtro Vigencia" });
    expect(activeTrigger.parentElement).toBe(clearBtn.parentElement);

    const tokensWrapper = container.querySelector(".h-\\[54px\\]");
    expect(tokensWrapper).not.toBeNull();
  });

  it("muestra solo el valor o prefijo abreviado cuando activeLabel lo indica conservando el nombre accesible", () => {
    const tokens = buildTokens({ vigencia: "opt1", dateFrom: "2026-11-01" });
    tokens[0] = { ...tokens[0]!, activeLabel: false };
    tokens[4] = { ...tokens[4]!, activeLabel: "Desde" };

    render(
      <UniversalFilterBar onSearchChange={vi.fn()} searchValue="" tokens={tokens} totalCount={6} />,
    );

    const vigenciaBtn = screen.getByRole("button", { name: "Vigencia: Opción Uno" });
    expect(vigenciaBtn).toHaveTextContent("Opción Uno");
    expect(vigenciaBtn).toHaveAttribute("title", "Vigencia: Opción Uno");

    const desdeBtn = screen.getByRole("button", { name: "Fecha Desde: 2026-11-01" });
    expect(desdeBtn).toHaveTextContent("Desde: 2026-11-01");
    expect(desdeBtn).toHaveAttribute("title", "Fecha Desde: 2026-11-01");
  });

  it("mantiene altura compacta de 1 fila en vistas simples con 3 o menos filtros", () => {
    const tokens = buildTokens().slice(0, 2);
    const { container } = render(
      <UniversalFilterBar onSearchChange={vi.fn()} searchValue="" tokens={tokens} totalCount={4} />,
    );

    expect(container.querySelector(".h-\\[54px\\]")).toBeNull();
    expect(container.querySelector(".min-h-6")).not.toBeNull();
  });

  it("colapsa en '+N filtros' cualquier token que exceda 2 filas y permite limpiarlo desde el popover", async () => {
    const user = userEvent.setup();
    const tokens = buildTokens({ status: "opt1", compliance: "opt2" });

    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.getAttribute("aria-hidden") === "true" ? 600 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      const parent = this.parentElement;
      if (parent?.getAttribute("aria-hidden") !== "true") return 0;
      const idx = Array.from(parent.children).indexOf(this);
      if (idx < 3) return 0;
      if (idx < 6) return 30;
      return 60;
    });
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      const parent = this.parentElement;
      if (parent?.getAttribute("aria-hidden") !== "true") return 0;
      const idx = Array.from(parent.children).indexOf(this);
      const col = idx % 3;
      return col * 180;
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      const parent = this.parentElement;
      if (parent?.getAttribute("aria-hidden") !== "true") return 0;
      const idx = Array.from(parent.children).indexOf(this);
      return idx >= tokens.length ? 110 : 170;
    });

    render(
      <UniversalFilterBar
        onClearAll={vi.fn()}
        onSearchChange={vi.fn()}
        searchValue=""
        tokens={tokens}
        totalCount={8}
      />,
    );

    const overflowTrigger = await screen.findByRole("button", {
      name: "Mostrar 3 filtros adicionales",
    });
    expect(overflowTrigger).toHaveTextContent("+3 filtros (2)");
    expect(screen.queryByRole("button", { name: "+ Fecha Hasta" })).toBeNull();

    await user.click(overflowTrigger);
    await waitFor(() => {
      expect(screen.getByText("Más filtros")).toBeVisible();
    });

    const clearStatus = screen.getByRole("button", { name: "Quitar filtro Estado" });
    await user.click(clearStatus);
    expect(tokens[6]?.onClear).toHaveBeenCalledTimes(1);
  });
});
