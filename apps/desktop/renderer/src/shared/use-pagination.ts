import { useCallback, useState } from "react";

/**
 * Administra página actual, tamaño de página y reinicio a la página inicial en listados tabulares.
 *
 * @param initialPageSize - Cantidad inicial de registros por página.
 * @returns Estado `page`/`pageSize` junto a `setPage`, `setPageSize` y `resetPage`.
 * @example
 * ```tsx
 * const { page, pageSize, setPage, resetPage } = usePagination(20);
 * ```
 */
export function usePagination(initialPageSize = 10) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const resetPage = useCallback(() => {
    setPage(1);
  }, []);

  return {
    page,
    pageSize,
    setPage,
    setPageSize,
    resetPage,
  };
}
