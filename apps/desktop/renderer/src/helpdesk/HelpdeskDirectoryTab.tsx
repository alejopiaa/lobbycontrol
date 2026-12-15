import type { HelpdeskContact } from "@lobbycontrol/contracts";
import { UniversalTableLayout, type EditorialColumnDef } from "@lobbycontrol/ui";
import { Pencil, Trash2 } from "lucide-react";
import { useMemo } from "react";

interface HelpdeskDirectoryTabProps {
  readonly contacts: readonly HelpdeskContact[];
  readonly onEditContact: (contact: HelpdeskContact) => void;
  readonly onDeleteContact: (contact: HelpdeskContact) => void;
}

/** Pestaña de directorio de contactos frecuentes de Mesa de Ayuda. */
export function HelpdeskDirectoryTab({
  contacts,
  onDeleteContact,
  onEditContact,
}: HelpdeskDirectoryTabProps) {
  const contactColumns = useMemo<ReadonlyArray<EditorialColumnDef<HelpdeskContact>>>(
    () => [
      {
        id: "name",
        header: "Nombre",
        renderCell: (row) => (
          <span className="block truncate font-medium text-foreground" title={row.name}>
            {row.name}
          </span>
        ),
      },
      {
        id: "department",
        header: "Dirección",
        renderCell: (row) => (
          <span className="block truncate" title={row.department ?? undefined}>
            {row.department ?? "—"}
          </span>
        ),
      },
      {
        id: "contact",
        header: "Correo / Teléfono",
        renderCell: (row) => (
          <div className="min-w-0">
            <div className="truncate" title={row.email ?? undefined}>
              {row.email ?? "—"}
            </div>
            <div className="truncate font-mono text-muted-foreground">{row.phone ?? "—"}</div>
          </div>
        ),
      },
      {
        id: "totalTickets",
        header: "Atenciones",
        mono: true,
        align: "right",
        widthClass: "w-24",
        renderCell: (row) => <span>{row.totalTickets}</span>,
      },
      {
        id: "actions",
        header: "Acciones",
        align: "right",
        widthClass: "w-20",
        renderCell: (row) => (
          <div className="inline-flex items-center gap-2">
            <button
              aria-label={`Editar contacto ${row.name}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => onEditContact(row)}
              type="button"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
            </button>
            <button
              aria-label={`Eliminar contacto ${row.name}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-danger"
              onClick={() => onDeleteContact(row)}
              type="button"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ),
      },
    ],
    [onDeleteContact, onEditContact],
  );

  return (
    <UniversalTableLayout
      columns={contactColumns}
      emptyMessage="Sin contactos registrados."
      getRowKey={(row) => row.id}
      rows={contacts}
    />
  );
}
