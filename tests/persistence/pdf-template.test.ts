import { describe, expect, test } from "vitest";
import { renderStructuredPdfBuffer } from "../../packages/persistence/src/pdf-template.js";

describe("plantilla PDF agrupada con detalle destacado", () => {
  test("agrupa cada registro con barra lateral y destaca Descripción en Donativos y Objeto del Viaje en Viajes", () => {
    const donationsPdf = renderStructuredPdfBuffer({
      title: "Registro de Donativos — Ley del Lobby",
      subtitle: "Consolidado general",
      reportCode: null,
      generatedAt: "2026-11-24",
      summary: [
        { label: "Registros exportados", value: "2" },
        { label: "Filtros activos", value: "Sin filtros" },
      ],
      sections: [
        {
          heading: "Donativos registrados",
          columns: ["Fecha", "Sujeto Pasivo", "Procedencia", "Descripción", "Ocasión", "Tipo"],
          rows: [
            [
              "15-10-2026",
              "Tomás Vodanovic Escudero\nAlcalde",
              "Prokart SpA",
              "Participación en Maratón de Santiago con inscripción completa",
              "Maratón de Santiago",
              "persona jurídica",
            ],
            [
              "01-10-2026",
              "Edison Aguilera Salazar\nConcejal",
              "Circo Panamericano",
              "Entradas de Cortesía Circo Panamericano para vecinos y juntas de vecinos",
              "Jornada de Circo",
              "otras entidades",
            ],
          ],
        },
      ],
      footerNote: null,
    });

    const donationsText = donationsPdf.toString("latin1");
    expect(donationsText.startsWith("%PDF-1.4")).toBe(true);
    // Etiqueta legible en negrita + contenido destacado en negrita NAVY (8.10pt)
    expect(donationsText).toContain("7.40 Tf\n(Descripci\\363n: ) Tj");
    expect(donationsText).toContain(
      "0.060 0.090 0.160 rg\n/F2 8.10 Tf\n(Participaci\\363n en Marat",
    );
    // Barra lateral indigo de agrupación y separador fuerte entre registros (0.90pt)
    expect(donationsText).toContain("0.90 w 0.730 0.790 0.870 RG");
    // No usa el antiguo tamaño pequeño en gris claro (7.10pt) para la descripción
    expect(donationsText).not.toContain("/F1 7.10 Tf");

    const travelsPdf = renderStructuredPdfBuffer({
      title: "Registro de Viajes — Ley del Lobby",
      subtitle: "Consolidado general",
      reportCode: null,
      generatedAt: "2026-11-24",
      summary: [
        { label: "Registros exportados", value: "1" },
        { label: "Filtros activos", value: "Sin filtros" },
      ],
      sections: [
        {
          heading: "Viajes registrados",
          columns: [
            "Fechas",
            "Sujeto Pasivo",
            "Destino",
            "Objeto del Viaje",
            "Ítems",
            "Costo Total",
            "Financiamiento",
          ],
          rows: [
            [
              "04-08-2026\nHasta 04-08-2026",
              "Tomás Vodanovic Escudero\nAlcalde",
              "Valparaíso, Chile",
              "Invitación al Senado de la República por tramitación de proyecto en Congreso Nacional",
              "Bencina/Combustible: $34.465 | TAG: $1.808",
              "$36.273",
              "Entidad Organizadora",
            ],
          ],
        },
      ],
      footerNote: null,
    });

    const travelsText = travelsPdf.toString("latin1");
    expect(travelsText).toContain("7.40 Tf\n(Objeto del Viaje: ) Tj");
    expect(travelsText).toContain("0.060 0.090 0.160 rg\n/F2 8.10 Tf\n(Invitaci\\363n al Senado");
    expect(travelsText).toContain("7.40 Tf\n(\\315tems: ) Tj");
    expect(travelsText).toContain("0.120 0.160 0.230 rg\n/F1 7.60 Tf\n(Bencina/Combustible");
  });

  test("no trunca descripciones mayores a 6 líneas y evita encabezados de sección huérfanos al pie de página", () => {
    const longDescription = Array.from(
      { length: 9 },
      (_, idx) => `Linea${idx + 1} detalle extenso completo del donativo registrado`,
    ).join(" ");
    const longPdf = renderStructuredPdfBuffer({
      title: "Registro de Donativos — Ley del Lobby",
      subtitle: "Consolidado general",
      reportCode: null,
      generatedAt: "2026-11-24",
      summary: [{ label: "Registros exportados", value: "1" }],
      sections: [
        {
          heading: "Donativos registrados",
          columns: ["Fecha", "Sujeto Pasivo", "Procedencia", "Descripción", "Ocasión", "Tipo"],
          rows: [
            [
              "24-11-2026",
              "Autoridad Uno",
              "Origen SpA",
              longDescription,
              "Evento",
              "persona jurídica",
            ],
          ],
        },
      ],
      footerNote: null,
    });
    const longText = longPdf.toString("latin1");
    expect(longText).toContain("Linea9");
    expect(longText).not.toContain("...) Tj");

    const fillerRows = Array.from({ length: 23 }, (_, idx) => [
      `01-10-2026`,
      `Autoridad ${idx + 1}`,
      `Destino ${idx + 1}`,
    ]);
    const twoSectionPdf = renderStructuredPdfBuffer({
      title: "Prueba de paginación",
      subtitle: null,
      reportCode: null,
      generatedAt: "2026-11-24",
      summary: [{ label: "Registros", value: "24" }],
      sections: [
        {
          heading: "Primera sección",
          columns: ["Fecha", "Autoridad", "Destino"],
          rows: fillerRows,
        },
        {
          heading: "Segunda sección",
          columns: ["Fecha", "Sujeto Pasivo", "Procedencia", "Descripción", "Ocasión", "Tipo"],
          rows: [
            [
              "02-10-2026",
              "Autoridad Final",
              "Origen SpA",
              "Detalle completo que exige espacio adicional junto a su cabecera",
              "Evento",
              "persona jurídica",
            ],
          ],
        },
      ],
      footerNote: null,
    });
    const twoSectionText = twoSectionPdf.toString("latin1");
    const firstPageStreamEnd = twoSectionText.indexOf("endstream");
    const secondHeadingPos = twoSectionText.indexOf("(Segunda secci\\363n) Tj");
    const finalRowPos = twoSectionText.indexOf("(Autoridad Final) Tj");
    expect(firstPageStreamEnd).toBeGreaterThan(-1);
    expect(secondHeadingPos).toBeGreaterThan(firstPageStreamEnd);
    expect(finalRowPos).toBeGreaterThan(secondHeadingPos);
    expect(twoSectionText).toContain("P\\341gina 2 de 2");
  });
});
