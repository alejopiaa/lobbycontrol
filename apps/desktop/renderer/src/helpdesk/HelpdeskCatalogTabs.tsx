import type { HelpdeskCatalogItem, HelpdeskDepartment } from "@lobbycontrol/contracts";
import { UniversalTableLayout, type EditorialColumnDef } from "@lobbycontrol/ui";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import { useMemo } from "react";

function CatalogRowActions({
  canMoveDown,
  canMoveUp,
  entityLabel,
  onDelete,
  onEdit,
  onMoveDown,
  onMoveUp,
}: {
  readonly entityLabel: string;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}) {
  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        aria-label={`Subir ${entityLabel}`}
        className="rounded-sm p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
        disabled={!canMoveUp}
        onClick={onMoveUp}
        type="button"
      >
        <ArrowUp aria-hidden="true" className="size-3.5" />
      </button>
      <button
        aria-label={`Bajar ${entityLabel}`}
        className="rounded-sm p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
        disabled={!canMoveDown}
        onClick={onMoveDown}
        type="button"
      >
        <ArrowDown aria-hidden="true" className="size-3.5" />
      </button>
      <button
        aria-label={`Editar ${entityLabel}`}
        className="rounded-sm p-1 text-muted-foreground hover:bg-muted"
        onClick={onEdit}
        type="button"
      >
        <Pencil aria-hidden="true" className="size-3.5" />
      </button>
      <button
        aria-label={`Eliminar ${entityLabel}`}
        className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-danger"
        onClick={onDelete}
        type="button"
      >
        <Trash2 aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}

/** Pestaña de administración de categorías reordenables en Mesa de Ayuda. */
export function HelpdeskCategoriesTab({
  allCategories,
  filteredCategories,
  isCatalogSearchActive,
  onDeleteCategory,
  onEditCategory,
  onMoveCategory,
}: {
  readonly allCategories: readonly HelpdeskCatalogItem[];
  readonly filteredCategories: readonly HelpdeskCatalogItem[];
  readonly isCatalogSearchActive: boolean;
  readonly onEditCategory: (category: HelpdeskCatalogItem) => void;
  readonly onDeleteCategory: (category: HelpdeskCatalogItem) => void;
  readonly onMoveCategory: (index: number, direction: -1 | 1) => void;
}) {
  const categoryColumns = useMemo<ReadonlyArray<EditorialColumnDef<HelpdeskCatalogItem>>>(
    () => [
      {
        id: "order",
        header: "Orden",
        mono: true,
        renderCell: (row) => <span className="font-mono text-muted-foreground">#{row.order}</span>,
      },
      {
        id: "name",
        header: "Nombre",
        renderCell: (row) => <span className="font-medium text-foreground">{row.name}</span>,
      },
      {
        id: "description",
        header: "Descripción",
        renderCell: (row) => (
          <span className="text-muted-foreground">{row.description ?? "—"}</span>
        ),
      },
      {
        id: "actions",
        header: "Acciones",
        align: "right",
        renderCell: (row) => {
          const idx = allCategories.findIndex((c) => c.id === row.id);
          return (
            <CatalogRowActions
              canMoveDown={!isCatalogSearchActive && idx >= 0 && idx < allCategories.length - 1}
              canMoveUp={!isCatalogSearchActive && idx > 0}
              entityLabel={`categoría ${row.name}`}
              onDelete={() => onDeleteCategory(row)}
              onEdit={() => onEditCategory(row)}
              onMoveDown={() => onMoveCategory(idx, 1)}
              onMoveUp={() => onMoveCategory(idx, -1)}
            />
          );
        },
      },
    ],
    [allCategories, isCatalogSearchActive, onDeleteCategory, onEditCategory, onMoveCategory],
  );

  return (
    <UniversalTableLayout
      columns={categoryColumns}
      emptyMessage="Sin categorías registradas."
      getRowKey={(row) => row.id}
      rows={filteredCategories}
    />
  );
}

/** Pestaña de administración de direcciones reordenables en Mesa de Ayuda. */
export function HelpdeskDepartmentsTab({
  allDepartments,
  filteredDepartments,
  isCatalogSearchActive,
  onDeleteDepartment,
  onEditDepartment,
  onMoveDepartment,
}: {
  readonly allDepartments: readonly HelpdeskDepartment[];
  readonly filteredDepartments: readonly HelpdeskDepartment[];
  readonly isCatalogSearchActive: boolean;
  readonly onEditDepartment: (department: HelpdeskDepartment) => void;
  readonly onDeleteDepartment: (department: HelpdeskDepartment) => void;
  readonly onMoveDepartment: (index: number, direction: -1 | 1) => void;
}) {
  const departmentColumns = useMemo<ReadonlyArray<EditorialColumnDef<HelpdeskDepartment>>>(
    () => [
      {
        id: "order",
        header: "Orden",
        mono: true,
        renderCell: (row) => <span className="font-mono text-muted-foreground">#{row.order}</span>,
      },
      {
        id: "acronym",
        header: "Sigla",
        mono: true,
        renderCell: (row) => (
          <span className="font-mono font-bold text-foreground">{row.acronym}</span>
        ),
      },
      {
        id: "name",
        header: "Nombre oficial",
        renderCell: (row) => <span className="text-foreground">{row.name}</span>,
      },
      {
        id: "actions",
        header: "Acciones",
        align: "right",
        renderCell: (row) => {
          const idx = allDepartments.findIndex((d) => d.id === row.id);
          return (
            <CatalogRowActions
              canMoveDown={!isCatalogSearchActive && idx >= 0 && idx < allDepartments.length - 1}
              canMoveUp={!isCatalogSearchActive && idx > 0}
              entityLabel={`dirección ${row.acronym}`}
              onDelete={() => onDeleteDepartment(row)}
              onEdit={() => onEditDepartment(row)}
              onMoveDown={() => onMoveDepartment(idx, 1)}
              onMoveUp={() => onMoveDepartment(idx, -1)}
            />
          );
        },
      },
    ],
    [allDepartments, isCatalogSearchActive, onDeleteDepartment, onEditDepartment, onMoveDepartment],
  );

  return (
    <UniversalTableLayout
      columns={departmentColumns}
      emptyMessage="Sin direcciones registradas."
      getRowKey={(row) => row.id}
      rows={filteredDepartments}
    />
  );
}
