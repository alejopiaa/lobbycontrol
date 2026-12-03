import { describe, expect, it } from "vitest";
import {
  EVALUATION_COMMITTEE_KEY,
  EVALUATION_COMMITTEE_LABEL,
  buildDirectionCatalogOptions,
  classifyPositionDirection,
  resolveDirectionKeyFilter,
} from "@lobbycontrol/contracts";

describe("classifyPositionDirection y buildDirectionCatalogOptions", () => {
  it("agrupa variantes de género, subrogancia y siglas bajo la misma dirección sin perder las siglas como búsqueda", () => {
    const positions = [
      "Director de Obras Municipales (DOM)",
      "Directora de Obras Municipales Subrogante",
      "Director Subrogante de Obras Municipales",
      "Subdirectora de Obras Municipales Suplente (S)",
      "Subdirector de Recursos Humanos",
      "Subdirectora de Recursos Humanos Subrogante",
      "Directora de Inspección",
      "Director de Inspección Suplente",
      "Alcalde",
      "Alcaldesa (S)",
      "2770-12-LE26 Integrante Comisión Evaluadora",
      "2770-45-LP25 Presidente Comisión Evaluadora",
      "22770-59-LE26",
      "27700-90-LE25",
      "27770-41-LE25",
      "770-165-LE22 CONSULTORÍA OPTIMIZACIÓN",
      "770-45-LE20",
    ];

    const options = buildDirectionCatalogOptions(positions);
    const obras = options.find((opt) => opt.label === "Dirección de Obras Municipales");
    const subObras = options.find((opt) => opt.label === "Subdirección de Obras Municipales");
    const subRrhh = options.find((opt) => opt.label === "Subdirección de Recursos Humanos");
    const fakeDirRrhh = options.find((opt) => opt.label === "Dirección de Recursos Humanos");
    const inspeccion = options.find((opt) => opt.label === "Dirección de Inspección");
    const alcaldia = options.find((opt) => opt.label === "Alcaldía");
    const comisiones = options.find((opt) => opt.value === EVALUATION_COMMITTEE_KEY);

    expect(obras).toBeDefined();
    expect(obras?.variantCount).toBe(3);
    expect(obras?.keywords).toContain("DOM");

    expect(subObras).toBeDefined();
    expect(subObras?.value).toBe("subdir:obras municipales");
    expect(subObras?.variantCount).toBe(1);

    expect(subRrhh).toBeDefined();
    expect(subRrhh?.value).toBe("subdir:recursos humanos");
    expect(subRrhh?.variantCount).toBe(2);
    expect(fakeDirRrhh).toBeUndefined();
    expect(resolveDirectionKeyFilter("subdir:recursos humanos")).toBe("subdir:recursos humanos");

    expect(inspeccion).toBeDefined();
    expect(inspeccion?.variantCount).toBe(2);

    expect(alcaldia).toBeDefined();
    expect(alcaldia?.variantCount).toBe(2);

    expect(comisiones).toBeDefined();
    expect(comisiones?.label).toBe(EVALUATION_COMMITTEE_LABEL);
    expect(comisiones?.variantCount).toBe(7);
    expect(comisiones?.keywords).toContain("2770-12-LE26");
    expect(comisiones?.keywords).toContain("770-45-LE20");
    expect(comisiones?.keywords).toContain("22770-59-LE26");
  });

  it("reconoce Comisiones Evaluadoras también cuando viene procurementCode explícito", () => {
    const info = classifyPositionDirection("Profesional SECPLA", "2770-8-L126");
    expect(info?.key).toBe(EVALUATION_COMMITTEE_KEY);
    expect(info?.label).toBe(EVALUATION_COMMITTEE_LABEL);
  });
});
