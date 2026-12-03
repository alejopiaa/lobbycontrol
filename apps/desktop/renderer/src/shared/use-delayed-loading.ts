import { useEffect, useState } from "react";

/**
 * Retrasa el indicador visual de carga para evitar parpadeos en consultas locales rápidas.
 *
 * @param loading - Estado real de carga de la operación en curso.
 * @param delayMs - Umbral de espera en milisegundos antes de hacer visible el indicador.
 * @returns `true` solo mientras `loading` siga activo y haya transcurrido `delayMs`.
 * @example
 * ```tsx
 * const showSkeleton = useDelayedLoading(loading, 140);
 * ```
 */
export function useDelayedLoading(loading: boolean, delayMs = 140): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!loading) {
      // Difiere el reinicio fuera del cuerpo del efecto para evitar renders sincrónicos en cascada.
      const resetTimer = window.setTimeout(() => setVisible(false), 0);
      return () => window.clearTimeout(resetTimer);
    }
    const timer = window.setTimeout(() => {
      setVisible(true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs, loading]);

  return loading && visible;
}
