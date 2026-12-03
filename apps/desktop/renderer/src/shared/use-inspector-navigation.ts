import { useCallback, useMemo } from "react";

/** Estado y controles de navegación secuencial dentro de un modal o panel inspector. */
export interface InspectorNavigation {
  /** Índice basado en cero del registro seleccionado, o `-1` si no está en la lista visible. */
  readonly activeIndex: number;
  readonly hasPrevious: boolean;
  readonly hasNext: boolean;
  /** Etiqueta legible de posición (ej. `"2 de 10"`) o `undefined` sin coincidencia. */
  readonly positionLabel: string | undefined;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
}

/**
 * Calcula navegación anterior/siguiente del inspector sobre la lista visible actual.
 *
 * @param items - Elementos actualmente visibles en la tabla o lista.
 * @param selected - Registro abierto en el inspector o `null`.
 * @param onSelect - Callback que actualiza el registro seleccionado al navegar.
 * @param getKey - Selector de clave única estable para emparejar cada elemento.
 * @returns Estado de posición y callbacks `onPrevious`/`onNext`.
 * @example
 * ```tsx
 * const nav = useInspectorNavigation(rows, selected, setSelected, (r) => r.id);
 * ```
 */
export function useInspectorNavigation<T>(
  items: ReadonlyArray<T>,
  selected: T | null,
  onSelect: (next: T) => void,
  getKey: (item: T) => string,
): InspectorNavigation {
  const activeIndex = useMemo(() => {
    if (!selected) return -1;
    const selectedKey = getKey(selected);
    return items.findIndex((item) => getKey(item) === selectedKey);
  }, [getKey, items, selected]);

  const hasPrevious = activeIndex > 0;
  const hasNext = activeIndex >= 0 && activeIndex < items.length - 1;
  const positionLabel = activeIndex >= 0 ? `${activeIndex + 1} de ${items.length}` : undefined;

  const onPrevious = useCallback(() => {
    if (activeIndex <= 0) return;
    const prevItem = items[activeIndex - 1];
    if (prevItem) onSelect(prevItem);
  }, [activeIndex, items, onSelect]);

  const onNext = useCallback(() => {
    if (activeIndex < 0 || activeIndex >= items.length - 1) return;
    const nextItem = items[activeIndex + 1];
    if (nextItem) onSelect(nextItem);
  }, [activeIndex, items, onSelect]);

  return {
    activeIndex,
    hasPrevious,
    hasNext,
    positionLabel,
    onPrevious,
    onNext,
  };
}
