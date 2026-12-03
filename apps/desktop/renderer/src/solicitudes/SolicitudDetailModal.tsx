import type { SolicitudListItem } from "@lobbycontrol/contracts";
import { Button, StatusIndicator, UniversalInspectorLayout } from "@lobbycontrol/ui";
import { ExternalLink } from "lucide-react";
import type { RefObject } from "react";
import { CopyableFolio } from "../shared/CopyableFolio";
import { MateriaDetailBlock } from "../shared/MateriaDetailBlock";
import {
  formatShortDate,
  resolveSolicitudCompliance,
  resolveStatusTone,
} from "../shared/status-semantics";

export interface SolicitudDetailModalProps {
  readonly selected: SolicitudListItem | null;
  readonly onClose: () => void;
  readonly returnFocusRef: RefObject<HTMLButtonElement | null>;
  readonly mode?: "solicitudes" | "por-publicar" | undefined;
  readonly onOpenPublicadaFolio?: ((folio: string) => void) | undefined;
  readonly onPrevious?: (() => void) | undefined;
  readonly onNext?: (() => void) | undefined;
  readonly hasPrevious?: boolean | undefined;
  readonly hasNext?: boolean | undefined;
  readonly positionLabel?: string | undefined;
}

export function SolicitudDetailModal({
  hasNext,
  hasPrevious,
  mode = "solicitudes",
  onClose,
  onNext,
  onOpenPublicadaFolio,
  onPrevious,
  positionLabel,
  returnFocusRef,
  selected,
}: SolicitudDetailModalProps) {
  const canOpenPublicada = Boolean(selected && onOpenPublicadaFolio && selected.folio);

  return (
    <UniversalInspectorLayout
      ariaLabel={
        selected ? `Detalle de solicitud ${selected.folio ?? "sin folio"}` : "Detalle de solicitud"
      }
      footer={
        canOpenPublicada && selected ? (
          <Button
            onClick={() => {
              const folio = selected.folio ?? "";
              onClose();
              onOpenPublicadaFolio?.(folio);
            }}
            size="sm"
            variant="secondary"
          >
            <ExternalLink aria-hidden="true" className="mr-1.5 size-3.5" />
            Ver en Publicadas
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
            label={selected.status ?? "Registro"}
            tone={resolveStatusTone(selected.status)}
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
          ? `Ing. ${formatShortDate(selected.entryDate)} · Lím. ${formatShortDate(selected.responseDeadline)}`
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
              <div className="text-muted-foreground">
                {selected.cleanPosition ?? selected.position ?? "—"}
              </div>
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
              <div className="font-mono text-xs uppercase text-muted-foreground">
                Agendamiento y Publicación
              </div>
              <div className="mt-0.5 text-foreground">
                Agenda: {formatShortDate(selected.scheduledDate)}
              </div>
              <div className="text-muted-foreground">
                Límite publicación: {formatShortDate(selected.publicationDeadline)}
              </div>
            </div>
            <div>
              <div className="font-mono text-xs uppercase text-muted-foreground">
                Cumplimiento y Tramitación
              </div>
              <div className="mt-1">
                {(() => {
                  const plazo = resolveSolicitudCompliance(selected, { mode });
                  return (
                    <StatusIndicator label={`${plazo.code} · ${plazo.detail}`} tone={plazo.tone} />
                  );
                })()}
              </div>
              {selected.responseDate ? (
                <div className="mt-0.5 text-muted-foreground">
                  Respondida: {formatShortDate(selected.responseDate)}
                </div>
              ) : null}
              {selected.delegatedBy ? (
                <div className="mt-0.5 text-muted-foreground">
                  Encomendada por: {selected.delegatedBy}
                </div>
              ) : null}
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
