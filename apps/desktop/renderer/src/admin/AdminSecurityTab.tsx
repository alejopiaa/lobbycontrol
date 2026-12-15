import { Button, Input } from "@lobbycontrol/ui";
import { KeyRound } from "lucide-react";
import type { FormEvent } from "react";

interface AdminSecurityTabProps {
  readonly credentialReady: boolean;
  readonly credentialPassword: string;
  readonly submitting: boolean;
  readonly onPasswordChange: (password: string) => void;
  readonly onSubmitCredential: (event: FormEvent) => void;
}

/** Pestaña de importación/reemplazo de credencial cifrada de publicación. */
export function AdminSecurityTab({
  credentialPassword,
  credentialReady,
  onPasswordChange,
  onSubmitCredential,
  submitting,
}: AdminSecurityTabProps) {
  return (
    <form className="space-y-4 border-b border-border pb-4 text-xs" onSubmit={onSubmitCredential}>
      <div className="space-y-1">
        <h2 className="text-sm font-bold text-foreground">Credencial de publicación</h2>
        <p className="text-muted-foreground">
          Habilita la publicación de snapshots hacia SharePoint y la gestión de usuarios. Al
          importar se abrirá el selector de archivos del sistema para cargar tu credencial.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-xs font-medium">
          <span>Contraseña de la credencial</span>
          <Input
            onChange={(event) => onPasswordChange(event.target.value)}
            placeholder="Ingresa la contraseña"
            required
            type="password"
            value={credentialPassword}
          />
        </label>
        <Button disabled={submitting} size="sm" type="submit">
          <KeyRound aria-hidden="true" className="mr-1.5 size-3.5" />
          {credentialReady ? "Reemplazar credencial" : "Importar credencial"}
        </Button>
      </div>
    </form>
  );
}
