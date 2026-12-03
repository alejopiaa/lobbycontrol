import { useCallback, useMemo } from "react";

export interface InspectorNavigation {
  readonly activeIndex: number;
  readonly hasPrevious: boolean;
  readonly hasNext: boolean;
  readonly positionLabel: string | undefined;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
}

/** Calcula navegación anterior/siguiente del inspector sobre la lista visible actual. */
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
