import {
  operationReceiptSchema,
  requestEnvelopeSchema,
  telemetryLogInputSchema,
} from "@lobbycontrol/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  createDispatcher,
  PublicOperationError,
  type DispatchCaller,
  type OperationHandler,
} from "../../apps/desktop/main/src/ipc/dispatch-core.js";

const owner: DispatchCaller = {
  webContentsId: 7,
  isMainFrame: true,
  trustedSession: true,
  url: "app://lobbycontrol/index.html",
};
const otherOwner: DispatchCaller = { ...owner, webContentsId: 8 };
const requestId = "7b755d32-0970-4a62-8da4-cb506159a251";

function telemetryMessage(id = requestId) {
  return {
    operationId: "telemetry.log",
    request: requestEnvelopeSchema(telemetryLogInputSchema).parse({
      schemaVersion: 1,
      requestId: id,
      payload: { code: "UI_READY", message: "Renderer listo.", severity: "info" },
    }),
  };
}

function cancelMessage(targetRequestId: string) {
  return {
    operationId: "operation.cancel",
    request: {
      schemaVersion: 1,
      requestId: crypto.randomUUID(),
      payload: { requestId: targetRequestId },
    },
  };
}

describe("dispatcher IPC", () => {
  it("rechaza frames, sesiones y orígenes no confiables", async () => {
    const dispatch = createDispatcher({ handlers: {} });
    for (const caller of [
      { ...owner, isMainFrame: false },
      { ...owner, trustedSession: false },
      { ...owner, url: "https://example.invalid/" },
      { ...owner, url: "app://usuario@lobbycontrol/index.html" },
      { ...owner, url: "app://lobbycontrol:4312/index.html" },
    ]) {
      await expect(dispatch(caller, telemetryMessage())).resolves.toMatchObject({
        ok: false,
        error: { code: "AUTH_UNTRUSTED_CALLER" },
      });
    }
  });

  it("valida entrada y salida en main", async () => {
    const validHandler: OperationHandler = (context) =>
      operationReceiptSchema.parse({ operationId: context.requestId, committed: true });
    const dispatch = createDispatcher({ handlers: { "telemetry.log": validHandler } });

    await expect(dispatch(owner, telemetryMessage())).resolves.toMatchObject({
      ok: true,
      data: { operationId: requestId, committed: true },
    });
    await expect(
      dispatch(owner, {
        operationId: "telemetry.log",
        request: { ...telemetryMessage().request, payload: { severity: "fatal" } },
      }),
    ).resolves.toMatchObject({ ok: false, error: { code: "VALIDATION_REQUEST" } });
  });

  it("convierte una salida interna inválida en un error público", async () => {
    const dispatch = createDispatcher({
      handlers: { "telemetry.log": () => ({ stack: "C:\\privado\\main.js" }) },
    });
    await expect(dispatch(owner, telemetryMessage())).resolves.toMatchObject({
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "No fue posible completar la operación.",
      },
    });
  });

  it("rechaza la ruta de backup retirada con un error público específico", async () => {
    const dispatch = createDispatcher({
      handlers: {
        "database.backup.deprecated": () => {
          throw new PublicOperationError(
            "FILE_GRANT_REQUIRED",
            "La copia de seguridad requiere un destino autorizado.",
          );
        },
      },
    });
    await expect(
      dispatch(owner, {
        operationId: "database.backup.deprecated",
        request: { schemaVersion: 1, requestId, payload: {} },
      }),
    ).resolves.toMatchObject({ ok: false, error: { code: "FILE_GRANT_REQUIRED" } });
  });

  it("cancela únicamente una operación del renderer propietario", async () => {
    let signalStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    const waitingHandler: OperationHandler = (context) =>
      new Promise((_resolve, reject) => {
        signalStarted?.();
        context.signal.addEventListener("abort", () => reject(new Error("cancelled")), {
          once: true,
        });
      });
    const dispatch = createDispatcher({ handlers: { "telemetry.log": waitingHandler } });
    const pending = dispatch(owner, telemetryMessage());
    await started;

    await expect(dispatch(otherOwner, cancelMessage(requestId))).resolves.toMatchObject({
      ok: true,
      data: { cancelled: false, committed: false },
    });
    await expect(dispatch(owner, cancelMessage(requestId))).resolves.toMatchObject({
      ok: true,
      data: { cancelled: true, committed: false },
    });
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "OPERATION_CANCELLED", retryable: true },
    });
  });

  it("rechaza identificadores de operación duplicados", async () => {
    let release: (() => void) | undefined;
    let firstStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    const handler: OperationHandler = (context) =>
      new Promise((resolve) => {
        firstStarted?.();
        release = () =>
          resolve(
            operationReceiptSchema.parse({ operationId: context.requestId, committed: true }),
          );
      });
    const dispatch = createDispatcher({ handlers: { "telemetry.log": handler } });
    const first = dispatch(owner, telemetryMessage());
    await started;
    await expect(dispatch(owner, telemetryMessage())).resolves.toMatchObject({
      ok: false,
      error: { code: "CONFLICT_OPERATION_BUSY", retryable: true },
    });
    release?.();
    await expect(first).resolves.toMatchObject({ ok: true });
  });

  it("no cancela una operación que ya cruzó la frontera de commit", async () => {
    let release: (() => void) | undefined;
    let committed: (() => void) | undefined;
    const committedSignal = new Promise<void>((resolve) => {
      committed = resolve;
    });
    const handler: OperationHandler = (context) =>
      new Promise((resolve) => {
        context.markCommitted();
        committed?.();
        release = () =>
          resolve(
            operationReceiptSchema.parse({ operationId: context.requestId, committed: true }),
          );
      });
    const dispatch = createDispatcher({ handlers: { "telemetry.log": handler } });
    const pending = dispatch(owner, telemetryMessage());
    await committedSignal;
    await expect(dispatch(owner, cancelMessage(requestId))).resolves.toMatchObject({
      ok: true,
      data: { cancelled: false, committed: true },
    });
    release?.();
    await expect(pending).resolves.toMatchObject({ ok: true, data: { committed: true } });
  });

  it("permite esperar indefinidamente en selectores de carpeta sin expirar por timeout mientras mantiene timeout en operaciones automáticas", async () => {
    vi.useFakeTimers();
    try {
      const grantId = "fg_0123456789abcdefghijklmn";
      let resolveDirectory!: (value: { cancelled: false; grantId: string }) => void;
      const directoryHandler: OperationHandler = () =>
        new Promise((resolve) => {
          resolveDirectory = resolve;
        });
      const slowAutomatedHandler: OperationHandler = (context) =>
        new Promise((_resolve, reject) => {
          context.signal.addEventListener("abort", () => reject(new Error("timeout")), {
            once: true,
          });
        });

      const dispatch = createDispatcher({
        handlers: {
          "desktop.directory.select": directoryHandler,
          "telemetry.log": slowAutomatedHandler,
        },
      });

      const pendingDialog = dispatch(owner, {
        operationId: "desktop.directory.select",
        request: {
          schemaVersion: 1,
          requestId: "8d621968-b73e-46be-8728-1f45c3cf8922",
          payload: { purpose: "bulk-pdf" },
        },
      });

      await vi.advanceTimersByTimeAsync(10 * 60_000);
      resolveDirectory({ cancelled: false, grantId });
      await expect(pendingDialog).resolves.toMatchObject({
        ok: true,
        data: { cancelled: false, grantId },
      });

      const pendingAutomated = dispatch(owner, telemetryMessage());
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(pendingAutomated).resolves.toMatchObject({
        ok: false,
        error: { code: "RUNTIME_TIMEOUT", retryable: true },
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
