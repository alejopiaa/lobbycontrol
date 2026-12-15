import type { PublicadaListItem } from "@lobbycontrol/contracts";
import { Button, StatusIndicator, UniversalInspectorLayout } from "@lobbycontrol/ui";
import { ArrowLeft, ExternalLink } from "lucide-react";
import type { RefObject } from "react";
import { CopyableFolio } from "../shared/CopyableFolio";
import {
  openExternalPlatformRecord,
  resolveExternalPlatformRecordId,
} from "../shared/external-platform-link";
import { MateriaDetailBlock } from "../shared/MateriaDetailBlock";
import {
  formatShortDate,
  formatTimeLabel,
  resolveComplianceTone,
} from "../shared/status-semantics";

/**
 * Propiedades del modal de detalle para una audiencia publicada.
 */
export interface PublicadaDetailModalProps {
  readonly selected: PublicadaListItem | null;
  readonly onClose: () => void;
  /** Referencia al disparador que recupera el foco al cerrar el modal. */
  readonly returnFocusRef: RefObject<HTMLButtonElement | null>;
  /** Callback opcional para navegar hacia la solicitud de origen por su folio. */
  readonly onOpenSolicitudFolio?: ((folio: string) => void) | undefined;
  /** Navega al registro anterior dentro de la vista paginada. */
  readonly onPrevious?: (() => void) | undefined;
  /** Navega al registro siguiente dentro de la vista paginada. */
  readonly onNext?: (() => void) | undefined;
  /** Indica si existe un registro previo disponible. */
  readonly hasPrevious?: boolean | undefined;
  /** Indica si existe un registro siguiente disponible. */
  readonly hasNext?: boolean | undefined;
  /** Etiqueta de posición actual dentro del conjunto listado. */
  readonly positionLabel?: string | undefined;
}

/**
 * Modal de solo lectura con los metadatos de publicación y acceso al folio de origen.
 *
 * @param props - Propiedades de visualización y navegación del modal.
 */
export function PublicadaDetailModal({
  hasNext,
  hasPrevious,
  onClose,
  onNext,
  onOpenSolicitudFolio,
  onPrevious,
  positionLabel,
  returnFocusRef,
  selected,
}: PublicadaDetailModalProps) {
  const originQuery = selected?.folio?.trim() || selected?.solicitudLobbyId?.trim() || "";
  const canOpenOrigin = Boolean(selected && onOpenSolicitudFolio && originQuery);
  const externalId = resolveExternalPlatformRecordId(selected?.lobbyId);

  return (
    <UniversalInspectorLayout
      ariaLabel={
        selected
          ? `Audiencia publicada ${selected.folio ?? "sin folio"}`
          : "Detalle de audiencia publicada"
      }
      footer={
        externalId || (canOpenOrigin && selected) ? (
          <div className="flex flex-wrap items-center gap-2">
            {externalId ? (
              <Button
                onClick={() => {
                  void openExternalPlatformRecord("publicada", externalId);
                }}
                size="sm"
                variant="secondary"
              >
                <ExternalLink aria-hidden="true" className="mr-1.5 size-3.5" />
                Ver en PLDL
              </Button>
            ) : null}
            {canOpenOrigin && selected ? (
              <Button
                onClick={() => {
                  // Cierra el modal antes de cambiar de pestaña/ruta para evitar superposiciones de foco.
                  onClose();
                  onOpenSolicitudFolio?.(originQuery);
                }}
                size="sm"
                variant="ghost"
              >
                <ArrowLeft aria-hidden="true" className="mr-1.5 size-3.5" />
                Ver solicitud origen
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
      hasNext={hasNext}
      hasPrevious={hasPrevious}
      headerActions={
        selected?.folio ? <CopyableFolio folio={selected.folio} iconOnly /> : undefined
      }
      headerBadge={
        selected ? (
          <StatusIndicator
            label={selected.compliance ?? "Publicada"}
            tone={resolveComplianceTone(selected.compliance)}
          />
        ) : undefined
      }
      onNext={onNext}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      onPrevious={onPrevious}
      open={selected !== null}
      positionLabel={positionLabel}
      returnFocusRef={returnFocusRef}
      scrollableBody={false}
      subtitle={
        selected
          ? `Aud. ${formatShortDate(selected.startDate)} · Pub. ${formatShortDate(selected.publishedAt)}`
          : undefined
      }
      title={selected?.folio ?? "Sin folio"}
    >
      {selected ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="grid shrink-0 grid-cols-1 gap-3 border-b border-border pb-3">
            <div>
              <div className="font-mono text-xs uppercase text-muted-foreground">Sujeto Pasivo</div>
              <div className="mt-0.5 font-semibold text-foreground">
                {selected.sujetoPasivo ?? "—"}
              </div>
              <div className="text-muted-foreground">{selected.position ?? "—"}</div>
            </div>
            <div>
              <div className="font-mono text-xs uppercase text-muted-foreground">
                Sujeto Activo / Representado
              </div>
              <div className="mt-0.5 font-semibold text-foreground">
                {selected.sujetoActivo ?? "—"}
                {selected.sujetoActivoRut ? ` (${selected.sujetoActivoRut})` : ""}
              </div>
              <div className="text-muted-foreground">
                {selected.represented ?? "A nombre propio"}
              </div>
            </div>
            <div>
              <div className="font-mono text-xs uppercase text-muted-foreground">Forma y Lugar</div>
              <div className="mt-0.5 text-foreground">{selected.format ?? "Presencial"}</div>
              <div className="text-muted-foreground">
                {[selected.place, selected.municipality].filter(Boolean).join(", ") || "—"}
              </div>
            </div>
            <div>
              <div className="font-mono text-xs uppercase text-muted-foreground">
                Horario y Duración
              </div>
              <div className="mt-0.5 text-foreground">
                {formatTimeLabel(selected.startDate)} – {formatTimeLabel(selected.endDate)}
              </div>
              <div className="text-muted-foreground">
                {selected.duration ? `${selected.duration} minutos` : "—"}
              </div>
            </div>
          </div>
          <MateriaDetailBlock
            detalleMateria={selected.detalleMateria}
            fillHeight
            materia={selected.materia}
          />
        </div>
      ) : null}
    </UniversalInspectorLayout>
  );
}
