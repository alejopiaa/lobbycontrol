import { Tooltip, TooltipContent, TooltipTrigger } from "@lobbycontrol/ui";

const MAX_TOOLTIP_CHARS = 350;

export interface TruncatedTextProps {
  readonly text: string | null | undefined;
  readonly fallback?: string | undefined;
  readonly className?: string | undefined;
}

export function TruncatedText({ text, fallback = "—", className }: TruncatedTextProps) {
  const normalized = text?.trim() ?? "";
  if (normalized.length === 0) {
    return <div className={className}>{fallback}</div>;
  }

  const tooltipText =
    normalized.length > MAX_TOOLTIP_CHARS
      ? `${normalized.slice(0, MAX_TOOLTIP_CHARS).trimEnd()}… (abre el detalle para leer completo)`
      : normalized;

  return (
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        <div className={className} title={tooltipText}>
          {normalized}
        </div>
      </TooltipTrigger>
      <TooltipContent className="max-w-md whitespace-normal break-words text-xs leading-relaxed">
        {tooltipText}
      </TooltipContent>
    </Tooltip>
  );
}
