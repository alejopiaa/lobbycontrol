import { useEffect, useState } from "react";

/** Retrasa el indicador visual de carga para evitar parpadeos en consultas locales rápidas. */
export function useDelayedLoading(loading: boolean, delayMs = 140): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!loading) {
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
