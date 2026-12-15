import type { ExternalPlatformRecordKind } from "@lobbycontrol/contracts";
import { notify } from "@lobbycontrol/ui";

const PLATFORM_RECORD_ID_PATTERN = /^\d{1,20}$/;

/**
 * Valida y normaliza un identificador numérico compatible con la plataforma externa.
 *
 * @param recordId - Identificador bruto del registro.
 * @returns Identificador numérico limpio o `null` si no cumple el formato esperado.
 */
export function resolveExternalPlatformRecordId(
  recordId: string | null | undefined,
): string | null {
  const normalized = recordId?.trim() ?? "";
  return PLATFORM_RECORD_ID_PATTERN.test(normalized) ? normalized : null;
}

/**
 * Solicita al proceso principal abrir en el navegador del sistema la ficha externa correspondiente.
 *
 * @param kind - Tipo de registro externo (`solicitud` o `publicada`).
 * @param recordId - Identificador numérico del registro en la plataforma externa.
 */
export async function openExternalPlatformRecord(
  kind: ExternalPlatformRecordKind,
  recordId: string,
): Promise<void> {
  const normalizedId = resolveExternalPlatformRecordId(recordId);
  if (!normalizedId) {
    notify.error("El registro no tiene un identificador numérico válido para abrir en PLDL.");
    return;
  }

  const desktopBridge = (
    window as {
      readonly lobbyControl?: {
        readonly desktop?: Partial<Window["lobbyControl"]["desktop"]>;
      };
    }
  ).lobbyControl?.desktop;

  if (typeof desktopBridge?.openExternalLink !== "function") {
    notify.error("No hay puente de escritorio disponible para abrir enlaces externos.");
    return;
  }

  try {
    const result = await desktopBridge.openExternalLink({ kind, recordId: normalizedId });
    if (!result.ok) {
      notify.error(result.error.message);
    }
  } catch {
    notify.error("No fue posible abrir el enlace externo en el navegador.");
  }
}
