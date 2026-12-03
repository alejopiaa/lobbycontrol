import type { PublicadaListItem } from "@lobbycontrol/contracts";
import { Button, StatusIndicator, UniversalInspectorLayout } from "@lobbycontrol/ui";
import { ExternalLink } from "lucide-react";
import type { RefObject } from "react";
import { CopyableFolio } from "../shared/CopyableFolio";
import { MateriaDetailBlock } from "../shared/MateriaDetailBlock";
import {
  formatShortDate,
  formatTimeLabel,
  resolveComplianceTone,
} from "../shared/status-semantics";

export interface PublicadaDetailModalProps {
  readonly selected: PublicadaListItem | null;
  readonly onClose: () => void;
  readonly returnFocusRef: RefObject<HTMLButtonElement | null>;
  readonly onOpenSolicitudFolio?: ((folio: string) => void) | undefined;
  readonly onPrevious?: (() => void) | undefined;
  readonly onNext?: (() => void) | undefined;
  readonly hasPrevious?: boolean | undefined;
  readonly hasNext?: boolean | undefined;
  readonly positionLabel?: string | undefined;
}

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
  const canOpenOrigin = Boolean(
    selected && onOpenSolicitudFolio && (selected.folio || selected.solicitudLobbyId),
  );

  return (
    <UniversalInspectorLayout
      ariaLabel={
        selected
          ? `Audiencia publicada ${selected.folio ?? "sin folio"}`
          : "Detalle de audiencia publicada"
      }
      footer={
        canOpenOrigin && selected ? (
          <Button
            onClick={() => {
              const folio = selected.folio ?? "";
              onClose();
              onOpenSolicitudFolio?.(folio);
            }}
            size="sm"
            variant="secondary"
          >
            <ExternalLink aria-hidden="true" className="mr-1.5 size-3.5" />
            Ver solicitud origen
          </Button>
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
