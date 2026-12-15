import type { AdminUser } from "@lobbycontrol/contracts";
import { StatusIndicator, UniversalTableLayout, type EditorialColumnDef } from "@lobbycontrol/ui";
import { Pencil, Trash2 } from "lucide-react";
import { useMemo } from "react";

interface AdminUsersTabProps {
  readonly canPublish: boolean;
  readonly submitting: boolean;
  readonly users: readonly AdminUser[];
  readonly userTotal: number;
  readonly hasSearchOrRoleFilter: boolean;
  readonly onEditUser: (user: AdminUser) => void;
  readonly onDeleteUser: (user: AdminUser) => void;
}

/** Pestaña de administración de usuarios autorizados en `users.db`. */
export function AdminUsersTab({
  canPublish,
  hasSearchOrRoleFilter,
  onDeleteUser,
  onEditUser,
  submitting,
  userTotal,
  users,
}: AdminUsersTabProps) {
  const userColumns = useMemo<ReadonlyArray<EditorialColumnDef<AdminUser>>>(
    () => [
      {
        id: "name",
        header: "Nombre / Correo",
        renderCell: (row) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground" title={row.name}>
              {row.name}
            </div>
            <div className="truncate font-mono text-muted-foreground" title={row.email}>
              {row.email}
            </div>
          </div>
        ),
      },
      {
        id: "role",
        header: "Rol",
        widthClass: "w-36",
        renderCell: (row) => <StatusIndicator label={row.role} tone="info" />,
      },
      {
        id: "rut",
        header: "Representación / Asistidos",
        mono: true,
        renderCell: (row) => {
          const text = row.assistedRuts ? `Asiste: ${row.assistedRuts}` : (row.rut ?? "Global");
          return (
            <span className="block truncate" title={text}>
              {text}
            </span>
          );
        },
      },
      {
        id: "actions",
        header: "Acciones",
        align: "right",
        widthClass: "w-20",
        renderCell: (row) => (
          <div className="inline-flex items-center gap-1.5">
            <button
              aria-label={`Editar usuario ${row.email}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
              disabled={!canPublish || submitting}
              onClick={() => onEditUser(row)}
              title={
                canPublish
                  ? "Editar usuario"
                  : "Requiere credencial de publicación activa en Seguridad"
              }
              type="button"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
            </button>
            <button
              aria-label={`Eliminar usuario ${row.email}`}
              className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-danger disabled:opacity-40"
              disabled={!canPublish || submitting}
              onClick={() => onDeleteUser(row)}
              title={
                canPublish
                  ? "Eliminar usuario"
                  : "Requiere credencial de publicación activa en Seguridad"
              }
              type="button"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ),
      },
    ],
    [canPublish, onDeleteUser, onEditUser, submitting],
  );

  return (
    <div className="space-y-3">
      {!canPublish ? (
        <p className="text-xs text-muted-foreground">
          Para crear, editar o eliminar usuarios debes cargar la credencial de publicación en la
          pestaña Seguridad.
        </p>
      ) : null}
      {userTotal > users.length && !hasSearchOrRoleFilter ? (
        <p className="text-xs text-muted-foreground">
          Se muestran los primeros {users.length} de {userTotal} usuarios. Usa la búsqueda o el
          filtro de rol para acotar el listado.
        </p>
      ) : null}
      <UniversalTableLayout
        columns={userColumns}
        emptyMessage="No hay usuarios coincidentes."
        getRowKey={(row) => row.id}
        rows={users}
      />
    </div>
  );
}
