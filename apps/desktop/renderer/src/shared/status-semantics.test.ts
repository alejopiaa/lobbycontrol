import { describe, expect, it } from "vitest";
import { diffIsoChileanBusinessDays } from "@lobbycontrol/contracts";
import {
  formatShortDateTime,
  hasValidDateValue,
  resolveSolicitudCompliance,
} from "./status-semantics";

describe("diffIsoChileanBusinessDays y resolveSolicitudCompliance", () => {
  it("descuenta fines de semana y feriados chilenos en el conteo de días hábiles", () => {
    // Miércoles 18-11-2026 a lunes 23-11-2026: jueves 19, viernes 20, lunes 23 = 3 días hábiles
    expect(diffIsoChileanBusinessDays("2026-11-18", "2026-11-23")).toBe(3);
    // Viernes 18 y sábado 19 de septiembre de 2026 (Fiestas Patrias): jueves 17-09 a lunes 21-09 = 1 día hábil
    expect(diffIsoChileanBusinessDays("2026-09-17", "2026-09-21")).toBe(1);
  });

  it("clasifica solicitudes Ingresada como DDP o FDP en formato dd-mm-aa (±Nd)", () => {
    // Miércoles 18-11-2026 a viernes 20-11-2026 = +2 días hábiles
    const ddp = resolveSolicitudCompliance(
      {
        status: "Ingresada",
        complianceStatus: "PENDIENTE_EN_PLAZO",
        responseDeadline: "2026-11-20",
      },
      { todayIso: "2026-11-18" },
    );
    expect(ddp.code).toBe("DDP");
    expect(ddp.detail).toBe("20-11-26 (+2d)");
    expect(ddp.tone).toBe("success");

    const dueToday = resolveSolicitudCompliance(
      {
        status: "Ingresada",
        complianceStatus: "PENDIENTE_EN_PLAZO",
        responseDeadline: "2026-11-18",
      },
      { todayIso: "2026-11-18" },
    );
    expect(dueToday.code).toBe("DDP");
    expect(dueToday.detail).toBe("18-11-26 (0d)");
    expect(dueToday.tone).toBe("success");

    // Viernes 13-11-2026 a miércoles 18-11-2026: lunes 16, martes 17, miércoles 18 = -3 días hábiles
    const fdp = resolveSolicitudCompliance(
      {
        status: "Ingresada",
        complianceStatus: "PENDIENTE_VENCIDA",
        responseDeadline: "2026-11-13",
      },
      { todayIso: "2026-11-18" },
    );
    expect(fdp.code).toBe("FDP");
    expect(fdp.detail).toBe("13-11-26 (-3d)");
    expect(fdp.tone).toBe("danger");
  });

  it("clasifica cualquier estado distinto de Ingresada como RDP o RFP con dd-mm-aa (±Nd)", () => {
    // Respondida 17-11-2026 vs límite 19-11-2026 => 2 días hábiles antes (+2d)
    const rdp = resolveSolicitudCompliance({
      status: "Aceptada",
      complianceStatus: "EN_PLAZO",
      responseDate: "2026-11-17",
      responseDeadline: "2026-11-19",
    });
    expect(rdp.code).toBe("RDP");
    expect(rdp.detail).toBe("17-11-26 (+2d)");
    expect(rdp.tone).toBe("success");

    const onLimit = resolveSolicitudCompliance({
      status: "Rechazada",
      complianceStatus: "EN_PLAZO",
      responseDate: "2026-11-20",
      responseDeadline: "2026-11-20",
    });
    expect(onLimit.code).toBe("RDP");
    expect(onLimit.detail).toBe("20-11-26 (0d)");
    expect(onLimit.tone).toBe("success");

    // Límite viernes 13-11-2026, respondida viernes 20-11-2026 => 5 días hábiles fuera de plazo (-5d)
    const rfp = resolveSolicitudCompliance({
      status: "Encomendada",
      complianceStatus: "FUERA_PLAZO",
      responseDate: "2026-11-20",
      responseDeadline: "2026-11-13",
    });
    expect(rfp.code).toBe("RFP");
    expect(rfp.detail).toBe("20-11-26 (-5d)");
    expect(rfp.tone).toBe("warning");
  });

  it("formatea fechas de agenda conservando la hora cuando existe", () => {
    expect(formatShortDateTime("2026-11-25 09:30")).toBe("25-11-2026 09:30");
    expect(formatShortDateTime("2026-11-25")).toBe("25-11-2026 (s/h)");
    expect(formatShortDateTime(null)).toBe("—");
  });

  it("normaliza fechas placeholder y clasifica PENDIENTE_VENCIDA sin fecha límite como FDP", () => {
    expect(hasValidDateValue(null)).toBe(false);
    expect(hasValidDateValue("")).toBe(false);
    expect(hasValidDateValue("-")).toBe(false);
    expect(hasValidDateValue("---")).toBe(false);
    expect(hasValidDateValue("null")).toBe(false);
    expect(hasValidDateValue("2026-11-19")).toBe(true);

    const overdueWithoutDate = resolveSolicitudCompliance({
      status: "Ingresada",
      complianceStatus: "PENDIENTE_VENCIDA",
      responseDeadline: "-",
    });
    expect(overdueWithoutDate.code).toBe("FDP");
    expect(overdueWithoutDate.tone).toBe("danger");
  });
});
