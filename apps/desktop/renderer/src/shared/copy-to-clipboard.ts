/**
 * Escribe texto en el portapapeles verificando que la API del navegador resuelva sin error.
 *
 * @param value - Cadena a copiar tras recortar espacios externos.
 * @returns `true` si la copia tuvo éxito; `false` si estaba vacía o falló el acceso al portapapeles.
 */
export async function copyTextToClipboard(value: string): Promise<boolean> {
  const clean = value.trim();
  if (!clean || !navigator.clipboard?.writeText) return false;
  try {
    await navigator.clipboard.writeText(clean);
    return true;
  } catch {
    return false;
  }
}
