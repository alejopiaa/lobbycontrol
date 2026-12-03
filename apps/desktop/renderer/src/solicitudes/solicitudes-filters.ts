export type SolicitudesFilterState = {
  readonly search: string;
  readonly validity: string;
  readonly direction: string;
  readonly sujetoPasivo: string;
  readonly position: string;
  readonly status: string;
  readonly compliance: string;
  readonly dateFrom: string;
  readonly dateTo: string;
};

export const EMPTY_SOLICITUDES_FILTERS: SolicitudesFilterState = {
  search: "",
  validity: "",
  direction: "",
  sujetoPasivo: "",
  position: "",
  status: "",
  compliance: "",
  dateFrom: "",
  dateTo: "",
};

export const SOLICITUDES_COMPLIANCE_OPTIONS = [
  { value: "en plazo", label: "En plazo (DDP / RDP)" },
  { value: "fuera de plazo", label: "Fuera de plazo (FDP / RFP)" },
] as const;
