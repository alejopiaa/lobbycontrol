/** Estado compartido de filtros para vistas tabulares y de tablero de solicitudes. */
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

/** Estado inicial vacío para reiniciar filtros de solicitudes. */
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

/** Opciones del selector de cumplimiento usadas por tabla y tablero de solicitudes. */
export const SOLICITUDES_COMPLIANCE_OPTIONS = [
  { value: "en plazo", label: "En plazo (DDP / RDP)" },
  { value: "fuera de plazo", label: "Fuera de plazo (FDP / RFP)" },
] as const;
