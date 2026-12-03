import { describe, expect, it } from "vitest";
import {
  ArtifactGrantRegistry,
  FileGrantRegistry,
} from "../../apps/desktop/main/src/ipc/capability-registry.js";

describe("capabilities de archivo", () => {
  it("liga cada grant a propietario y propósito y lo consume una sola vez", () => {
    const grants = new FileGrantRegistry(() => 1_000, 5_000);
    const grantId = grants.issue(7, "pdf-report", "C:\\privado\\reporte.pdf");
    expect(grantId).toMatch(/^fg_[A-Za-z0-9_-]{24,128}$/);
    expect(grants.claim(8, grantId, "pdf-report")).toBeNull();
    expect(grants.claim(7, grantId, "excel-report")).toBeNull();
    expect(grants.claim(7, grantId, "pdf-report")).toBe("C:\\privado\\reporte.pdf");
    expect(grants.claim(7, grantId, "pdf-report")).toBeNull();
  });

  it("permite reutilizar un grant bulk-pdf del mismo propietario hasta release o vencimiento", () => {
    let now = 2_000;
    const grants = new FileGrantRegistry(() => now, 500);
    const bulkGrant = grants.issue(7, "bulk-pdf", "C:\\lote");
    expect(grants.claim(8, bulkGrant, "bulk-pdf")).toBeNull();
    expect(grants.claim(7, bulkGrant, "pdf-report")).toBeNull();
    expect(grants.claim(7, bulkGrant, "bulk-pdf")).toBe("C:\\lote");
    expect(grants.claim(7, bulkGrant, "bulk-pdf")).toBe("C:\\lote");
    expect(grants.release(7, bulkGrant)).toBe(true);
    expect(grants.claim(7, bulkGrant, "bulk-pdf")).toBeNull();

    const expiringGrant = grants.issue(7, "bulk-pdf", "C:\\lote2");
    expect(grants.claim(7, expiringGrant, "bulk-pdf")).toBe("C:\\lote2");
    now = 2_500;
    expect(grants.claim(7, expiringGrant, "bulk-pdf")).toBeNull();
  });

  it("expira grants y hace release idempotente sin revelar la ruta", () => {
    let now = 1_000;
    const grants = new FileGrantRegistry(() => now, 100);
    const expired = grants.issue(7, "bulk-pdf", "C:\\privado");
    now = 1_101;
    expect(grants.claim(7, expired, "bulk-pdf")).toBeNull();

    const active = grants.issue(7, "bulk-pdf", "C:\\privado");
    expect(grants.release(8, active)).toBe(false);
    expect(grants.release(7, active)).toBe(true);
    expect(grants.release(7, active)).toBe(false);
  });

  it("protege artefactos por propietario, vencimiento y uso único", () => {
    let now = 10;
    const artifacts = new ArtifactGrantRegistry(() => now, 100);
    const artifactId = artifacts.issue(7, "C:\\privado\\reporte.pdf");
    expect(artifactId).toMatch(/^ar_[A-Za-z0-9_-]{24,128}$/);
    expect(artifacts.claim(8, artifactId)).toBeNull();
    expect(artifacts.claim(7, artifactId)).toBe("C:\\privado\\reporte.pdf");
    expect(artifacts.claim(7, artifactId)).toBeNull();

    const expired = artifacts.issue(7, "C:\\privado\\otro.pdf");
    now = 111;
    expect(artifacts.claim(7, expired)).toBeNull();
  });
});
