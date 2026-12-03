import { ipcInvokeChannel } from "@lobbycontrol/contracts";
import { ipcMain, session, type IpcMainInvokeEvent } from "electron";
import { createDispatcher, type DispatchCaller } from "./dispatch-core.js";
import { platformHandlers } from "./platform-handlers.js";

const dispatch = createDispatcher({
  handlers: platformHandlers,
  onInternalError: (correlationId, operationId) => {
    console.error(`[desktop:${correlationId}] Falló la operación ${operationId}.`);
  },
});

function callerFromEvent(event: IpcMainInvokeEvent): DispatchCaller {
  return {
    webContentsId: event.sender.id,
    // Valida origen estricto contra frame principal y defaultSession para rechazar iframes o particiones externas.
    isMainFrame: event.senderFrame === event.sender.mainFrame,
    trustedSession: event.sender.session === session.defaultSession,
    url: event.senderFrame?.url ?? "",
  };
}

/**
 * Registra el canal IPC único en `ipcMain` delegando validación, concurrencia y ejecución al dispatcher central.
 */
export function registerIpcDispatcher(): void {
  ipcMain.handle(ipcInvokeChannel, (event, message: unknown) =>
    dispatch(callerFromEvent(event), message),
  );
}
