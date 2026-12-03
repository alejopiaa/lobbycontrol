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
    isMainFrame: event.senderFrame === event.sender.mainFrame,
    trustedSession: event.sender.session === session.defaultSession,
    url: event.senderFrame?.url ?? "",
  };
}

export function registerIpcDispatcher(): void {
  ipcMain.handle(ipcInvokeChannel, (event, message: unknown) =>
    dispatch(callerFromEvent(event), message),
  );
}
