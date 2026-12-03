import {
  excelGenerateInputSchema,
  pdfGenerateInputSchema,
  type SolicitudListItem,
} from "@lobbycontrol/contracts";
import { describe, expect, it } from "vitest";
import {
  abbreviateReportPosition,
  buildConsolidatedExcelRows,
  buildConsolidatedPdfDocumentModel,
  buildSubjectRapPdfDocumentModel,
  buildSubjectRapPdfFileName,
  groupAndAggregateReportRows,
} from "./report-export-builders";

type TestSolicitudRow = SolicitudListItem & { readonly pendingPublication?: boolean };

function buildSampleRow(overrides: Partial<TestSolicitudRow>): TestSolicitudRow {
  return {
    id: "1",
    lobbyId: "101",
    folio: "MU163AW001",
    entryDate: "2026-11-01",
    responseDate: null,
    scheduledDate: null,
    sujetoPasivo: "Persona Base",
    position: "Director de Control",
    sujetoActivo: "Gestor Externo",
    sujetoActivoRut: "1-9",
    represented: "Empresa X",
    gender: "M",
    materia: "Materia extensa confidencial que no debe aparecer en PDF RAP",
    detalleMateria: "Detalle muy extenso de materia mayor a 2000 caracteres ".repeat(60),
    status: "Ingresada",
    cleanPosition: "Director de Control",
    procurementCode: null,
    responseDeadline: "2026-11-06",
    businessDaysToRespond: null,
    complianceStatus: "EN_PLAZO",
    publicationDeadline: null,
    delegatedBy: null,
    current: true,
    pendingPublication: false,
    ...overrides,
  };
}

describe("report-export-builders", () => {
  it("abrevia cargos sin falsos positivos y respeta prioridad en generación masiva", () => {
    expect(abbreviateReportPosition("Alcaldesa Subrogante - Nombre", null)).toBe("ALC");
    expect(abbreviateReportPosition("Administrador Local - Nombre", null)).toBe("ADM");
    expect(abbreviateReportPosition("Directora de Tecnología y Comunicaciones (DITEC)", null)).toBe(
      "DITEC",
    );
    expect(
      abbreviateReportPosition("Director de Secretaría Comunal de Planificación (SECPLA)", null),
    ).toBe("SECPLA");
    expect(abbreviateReportPosition("Secretaria General Subrogante", null)).toBe("SECMUN");
    expect(abbreviateReportPosition("Encargado de Comunicaciones Alcaldía", null)).toBe("COMS");
    expect(abbreviateReportPosition("Jefa de Gabinete Alcaldía", null)).toBe("JGAB");
    expect(
      abbreviateReportPosition(
        "Integrante de Comisión Evaluadora formada en el marco de la Ley N° 19886",
        null,
      ),
    ).toBe("CE");

    const rows: TestSolicitudRow[] = [
      buildSampleRow({
        id: "r1",
        folio: "F-CTRL",
        sujetoPasivo: "Zulema Control",
        cleanPosition: "Directora de Control",
      }),
      buildSampleRow({
        id: "r2",
        folio: "F-CON",
        sujetoPasivo: "Ana Concejala",
        cleanPosition: "Concejala",
      }),
      buildSampleRow({
        id: "r3",
        folio: "F-ALC",
        sujetoPasivo: "Tomás Alcalde",
        cleanPosition: "Alcalde",
      }),
      buildSampleRow({
        id: "r4",
        folio: "F-DOM",
        sujetoPasivo: "Carlos Obras",
        cleanPosition: "Director de Obras (DOM)",
      }),
    ];

    const consolidated = groupAndAggregateReportRows(rows, (row) =>
      Boolean(row.pendingPublication),
    );
    expect(consolidated.groups.map((g) => g.abbr)).toEqual(["ALC", "CON", "DOM", "CTRL"]);
  });

  it("construye modelos RAP individuales de 7 columnas sin Materia y soporta >2000 filas", () => {
    const pendingRow = buildSampleRow({
      id: "p1",
      folio: "F-PP-1",
      sujetoPasivo: "Andrea Loreto Olivares Céspedes",
      cleanPosition: "Encargada de Rentas",
      status: "Aceptada",
      responseDate: "2026-11-02",
      scheduledDate: "2026-11-10 10:00",
      publicationDeadline: "2026-11-18",
      complianceStatus: "FUERA_PLAZO",
      pendingPublication: true,
    });
    const inTimeRow = buildSampleRow({
      id: "p2",
      folio: "F-ING-1",
      sujetoPasivo: "Andrea Loreto Olivares Céspedes",
      cleanPosition: "Encargada de Rentas",
      status: "Ingresada",
      responseDate: null,
      responseDeadline: "2026-11-26",
      complianceStatus: "PENDIENTE_EN_PLAZO",
      pendingPublication: false,
    });

    const consolidated = groupAndAggregateReportRows(
      [pendingRow, inTimeRow],
      (row) => Boolean((row as TestSolicitudRow).pendingPublication),
      "2026-11-20",
    );
    expect(consolidated.groups).toHaveLength(1);
    const group = consolidated.groups[0]!;
    expect(group.total).toBe(2);
    expect(group.pendingPublication).toBe(1);
    expect(group.aceptada).toBe(0);
    expect(group.ingresada).toBe(1);
    expect(group.overdue).toBe(1);
    expect(group.inTime).toBe(1);

    const fileName = buildSubjectRapPdfFileName("RAP261120-005", group.position, group.name, null);
    expect(fileName).toBe("RAP261120-005_REN_AndreaLoretoOlivaresCespedes.pdf");

    const veryLongName = "Nombre Extremadamente Largo ".repeat(10);
    const cappedFileName = buildSubjectRapPdfFileName(
      "RAP261120-006",
      "Alcalde",
      veryLongName,
      null,
    );
    expect(cappedFileName.length).toBeLessThanOrEqual(128);
    expect(cappedFileName.endsWith(".pdf")).toBe(true);

    const model = buildSubjectRapPdfDocumentModel({
      group,
      rapCode: "RAP261120-005",
      activeFiltersSummary: "Vigencia: Solo Vigentes",
      generatedAt: "2026-11-20",
      isPendingPublication: (row) => Boolean((row as TestSolicitudRow).pendingPublication),
      todayIso: "2026-11-20",
    });

    expect(model.sections[0]?.columns).toEqual([
      "#",
      "Folio",
      "Cargo",
      "Ingreso / Plazo Resp.",
      "Agenda / Plazo Pub.",
      "Estado",
      "Plazo / Retraso",
    ]);
    const serialized = JSON.stringify(model);
    expect(serialized).not.toContain("Materia extensa confidencial");
    expect(serialized).not.toContain("Gestor Externo");

    expect(() =>
      pdfGenerateInputSchema.parse({
        targetMode: "bulk-directory",
        grantId: "fg_0123456789abcdefghijklmn",
        fileName,
        documentModel: model,
      }),
    ).not.toThrow();

    const oversizedRows = Array.from({ length: 2050 }, (_, idx) =>
      buildSampleRow({ id: `ov-${idx}`, folio: `F-OV-${idx}`, sujetoPasivo: "Persona Masiva" }),
    );
    const oversizedGroup = groupAndAggregateReportRows(oversizedRows, () => false).groups[0]!;
    const multiSectionModel = buildSubjectRapPdfDocumentModel({
      group: oversizedGroup,
      rapCode: "RAP261120-010",
      activeFiltersSummary: "Sin filtros",
      generatedAt: "2026-11-20",
      isPendingPublication: () => false,
    });
    expect(multiSectionModel.sections).toHaveLength(2);
    expect(multiSectionModel.sections[0]?.rows).toHaveLength(2000);
    expect(multiSectionModel.sections[1]?.rows).toHaveLength(50);
    expect(() =>
      pdfGenerateInputSchema.parse({
        targetMode: "bulk-directory",
        grantId: "fg_0123456789abcdefghijklmn",
        fileName: "RAP261120-010_CTRL_PersonaMasiva.pdf",
        documentModel: multiSectionModel,
      }),
    ).not.toThrow();
  });

  it("construye Consolidado PDF y Consolidado Excel con totales consistentes y sin folios RAP", () => {
    const rows: TestSolicitudRow[] = [
      buildSampleRow({
        id: "1",
        folio: "F1",
        sujetoPasivo: "Alcalde Uno",
        cleanPosition: "Alcalde",
        status: "Ingresada",
        responseDeadline: "2026-10-01",
        complianceStatus: "PENDIENTE_VENCIDA",
      }),
      buildSampleRow({
        id: "2",
        folio: "F2",
        sujetoPasivo: "Alcalde Uno",
        cleanPosition: "Alcalde",
        status: "Aceptada",
        responseDate: "2026-11-02",
        scheduledDate: "2026-11-15 09:00",
        publicationDeadline: "2099-12-01",
        complianceStatus: "EN_PLAZO",
        pendingPublication: true,
      }),
      buildSampleRow({
        id: "3",
        folio: "F3",
        sujetoPasivo: "Director Dos",
        cleanPosition: "Director de Control",
        status: "Suspendida",
        responseDate: "2026-11-03",
        responseDeadline: "2026-11-10",
        complianceStatus: "EN_PLAZO",
      }),
    ];

    const consolidated = groupAndAggregateReportRows(
      rows,
      (row) => Boolean((row as TestSolicitudRow).pendingPublication),
      "2026-11-20",
    );

    const pdfModel = buildConsolidatedPdfDocumentModel({
      consolidated,
      activeFiltersSummary: "Vigencia: Solo Vigentes",
      generatedAt: "2026-11-20",
    });
    expect(pdfModel.reportCode).toBeNull();
    expect(pdfModel.sections[0]?.columns).toHaveLength(11);
    expect(pdfModel.sections[0]?.rows).toHaveLength(3);
    expect(pdfModel.sections[0]?.rows[2]).toEqual([
      "TOTALES CONSOLIDADOS",
      "3",
      "1",
      "0",
      "0",
      "1",
      "0",
      "0",
      "1",
      "2",
      "1",
    ]);
    expect(() =>
      pdfGenerateInputSchema.parse({
        targetMode: "single-file",
        grantId: "fg_0123456789abcdefghijklmn",
        documentModel: pdfModel,
      }),
    ).not.toThrow();

    const excelRows = buildConsolidatedExcelRows(consolidated);
    expect(excelRows).toHaveLength(3);
    expect(excelRows[0]).toMatchObject({
      "Sujeto Pasivo": "Alcalde Uno",
      Sigla: "ALC",
      Total: 2,
      Ingresada: 1,
      "Pendiente Pub.": 1,
      "En Plazo": 1,
      "Fuera de Plazo": 1,
    });
    expect(excelRows[2]).toMatchObject({
      "Sujeto Pasivo": "TOTALES CONSOLIDADOS",
      Total: 3,
      Suspendida: 1,
      "Pendiente Pub.": 1,
      "En Plazo": 2,
      "Fuera de Plazo": 1,
    });
    expect(() =>
      excelGenerateInputSchema.parse({
        grantId: "fg_0123456789abcdefghijklmn",
        sheetName: "Consolidado",
        rows: [...excelRows],
      }),
    ).not.toThrow();
  });

  it("incluye la totalidad de los filtros aplicados sin truncamiento en Consolidado PDF y Generación Masiva", () => {
    const row = buildSampleRow({
      id: "flt-1",
      folio: "MU163AW777",
      sujetoPasivo: "Persona Filtro Largo",
      cleanPosition: "Director de Administración y Finanzas",
      status: "Ingresada",
      complianceStatus: "EN_PLAZO",
    });
    const consolidated = groupAndAggregateReportRows([row], () => false, "2026-11-20");

    const longFilters = [
      "Estados: Ingresada, Aceptada, Rechazada, Suspendida, Cancelada, Encomendada, Pendiente de publicación",
      "Vigencia: Solo Vigentes",
      "Dirección: Dirección de Administración y Finanzas (DAF)",
      "Sujeto Pasivo: Persona Filtro Largo con Segundo Apellido",
      "Cargo: Director de Administración y Finanzas Subrogante",
      "Fecha Desde: 01-01-2026",
      "Fecha Hasta: 30-11-2026",
    ].join(" · ");
    expect(longFilters.length).toBeGreaterThan(350);

    const consolidatedModel = buildConsolidatedPdfDocumentModel({
      consolidated,
      activeFiltersSummary: longFilters,
      generatedAt: "2026-11-20",
    });
    expect(consolidatedModel.summary).toContainEqual({
      label: "Filtros aplicados",
      value: longFilters,
    });
    expect(consolidatedModel.subtitle).toBe("Resumen consolidado por Sujeto Pasivo y Cargo");
    expect(() =>
      pdfGenerateInputSchema.parse({
        targetMode: "single-file",
        grantId: "fg_0123456789abcdefghijklmn",
        documentModel: consolidatedModel,
      }),
    ).not.toThrow();

    const rapModel = buildSubjectRapPdfDocumentModel({
      group: consolidated.groups[0]!,
      rapCode: "RAP261120-001",
      activeFiltersSummary: longFilters,
      generatedAt: "2026-11-20",
      isPendingPublication: () => false,
      todayIso: "2026-11-20",
    });
    expect(rapModel.summary).toContainEqual({
      label: "Filtros aplicados",
      value: longFilters,
    });
    expect(rapModel.footerNote).toBe("Correlativo RAP: RAP261120-001 · 1 solicitud");
    expect(rapModel.footerNote).not.toContain("Filtros:");
    expect(() =>
      pdfGenerateInputSchema.parse({
        targetMode: "bulk-directory",
        grantId: "fg_0123456789abcdefghijklmn",
        fileName: "RAP261120-001_DAF_PersonaFiltroLargo.pdf",
        documentModel: rapModel,
      }),
    ).not.toThrow();
  });
});
