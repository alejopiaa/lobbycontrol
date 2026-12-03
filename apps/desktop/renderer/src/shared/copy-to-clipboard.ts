/** Escribe texto en el portapapeles verificando que la API del navegador resuelva sin error. */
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
