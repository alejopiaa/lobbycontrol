import {
  PersistenceError,
  type AlertManagedStateRecord,
  type AlertMutationItemRecord,
  type AlertTypeRecord,
  type CalendarEventsQueryRecord,
  type DashboardAnalyticsQueryRecord,
  type DonativoListQueryRecord,
  type SolicitudListQueryRecord,
  type SolicitudTabCountsQueryRecord,
  type SujetoPasivoIncorporacionListQueryRecord,
  type SujetoPasivoListQueryRecord,
  type SujetoPasivoSearchQueryRecord,
  type ViajeListQueryRecord,
} from "../types.js";
import {
  isRecord,
  nonNegativeIntegerField,
  nullableStringField,
  queryTextField,
  stringField,
} from "./fields.js";

export function solicitudTabCountsQuery(value: unknown): SolicitudTabCountsQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const validity = queryTextField(value, "validity");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (validity !== "all" && validity !== "current" && validity !== "expired") {
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  }
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  const position =
    typeof value.position === "string" ? queryTextField(value, "position") : undefined;
  const direction =
    typeof value.direction === "string" ? queryTextField(value, "direction") : undefined;
  const compliance =
    typeof value.compliance === "string" ? queryTextField(value, "compliance") : undefined;
  const search = typeof value.search === "string" ? queryTextField(value, "search") : undefined;
  let statuses: readonly string[] | undefined;
  if (value.statuses !== undefined) {
    if (
      !Array.isArray(value.statuses) ||
      value.statuses.length > 16 ||
      value.statuses.some((item) => typeof item !== "string" || item.length > 500)
    ) {
      throw new PersistenceError("REQUEST_INVALID", "El filtro de estados no es válido.");
    }
    statuses = value.statuses as readonly string[];
  }
  return {
    folio: queryTextField(value, "folio"),
    sujetoPasivo: queryTextField(value, "sujetoPasivo"),
    sujetoActivo: queryTextField(value, "sujetoActivo"),
    materia: queryTextField(value, "materia"),
    status: queryTextField(value, "status"),
    ...(statuses !== undefined ? { statuses } : {}),
    validity,
    dateFrom,
    dateTo,
    ...(position !== undefined ? { position } : {}),
    ...(direction !== undefined ? { direction } : {}),
    ...(compliance !== undefined ? { compliance } : {}),
    ...(search !== undefined ? { search } : {}),
  };
}

export function solicitudListQuery(value: unknown): SolicitudListQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100) {
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  }
  if (value.pendingPublication !== undefined && typeof value.pendingPublication !== "boolean") {
    throw new PersistenceError("REQUEST_INVALID", "El filtro de publicación no es válido.");
  }
  let pendingPublicationDateMode: "entry" | "scheduled" | "by_status_deadline" | undefined;
  if (value.pendingPublicationDateMode !== undefined) {
    if (
      value.pendingPublicationDateMode !== "entry" &&
      value.pendingPublicationDateMode !== "scheduled" &&
      value.pendingPublicationDateMode !== "by_status_deadline"
    ) {
      throw new PersistenceError(
        "REQUEST_INVALID",
        "El modo de fecha de publicación no es válido.",
      );
    }
    pendingPublicationDateMode = value.pendingPublicationDateMode;
  }
  if (value.includeSummary !== undefined && typeof value.includeSummary !== "boolean") {
    throw new PersistenceError("REQUEST_INVALID", "El indicador de resumen no es válido.");
  }
  let boardStage: "scheduled_future" | "pending_publication_past" | undefined;
  if (value.boardStage !== undefined) {
    if (
      value.boardStage !== "scheduled_future" &&
      value.boardStage !== "pending_publication_past"
    ) {
      throw new PersistenceError("REQUEST_INVALID", "La etapa de tablero no es válida.");
    }
    boardStage = value.boardStage;
  }
  return {
    ...solicitudTabCountsQuery(value),
    page,
    limit,
    ...(value.pendingPublication !== undefined
      ? { pendingPublication: value.pendingPublication }
      : {}),
    ...(pendingPublicationDateMode !== undefined ? { pendingPublicationDateMode } : {}),
    ...(boardStage !== undefined ? { boardStage } : {}),
    ...(value.includeSummary !== undefined ? { includeSummary: value.includeSummary } : {}),
  };
}

export function calendarEventsQuery(value: unknown): CalendarEventsQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const startDate = queryTextField(value, "startDate");
  const endDate = queryTextField(value, "endDate");
  const validity = queryTextField(value, "validity");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
    startDate > endDate
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  if (validity !== "all" && validity !== "current" && validity !== "expired") {
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  }
  return { startDate, endDate, search: queryTextField(value, "search"), validity };
}

export function viajeListQuery(value: unknown): ViajeListQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  const validity = queryTextField(value, "validity");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100) {
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  }
  if (validity !== "all" && validity !== "current" && validity !== "expired") {
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  }
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  const search = typeof value.search === "string" ? queryTextField(value, "search") : undefined;
  const direction =
    typeof value.direction === "string" ? queryTextField(value, "direction") : undefined;
  return {
    page,
    limit,
    validity,
    dateFrom,
    dateTo,
    sujetoPasivo: queryTextField(value, "sujetoPasivo"),
    position: queryTextField(value, "position"),
    funder: queryTextField(value, "funder"),
    destination: queryTextField(value, "destination"),
    ...(direction !== undefined ? { direction } : {}),
    ...(search !== undefined ? { search } : {}),
  };
}

export function donativoListQuery(value: unknown): DonativoListQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  const validity = queryTextField(value, "validity");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100) {
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  }
  if (validity !== "all" && validity !== "current" && validity !== "expired") {
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  }
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  const search = typeof value.search === "string" ? queryTextField(value, "search") : undefined;
  const direction =
    typeof value.direction === "string" ? queryTextField(value, "direction") : undefined;
  return {
    page,
    limit,
    validity,
    dateFrom,
    dateTo,
    sujetoPasivo: queryTextField(value, "sujetoPasivo"),
    position: queryTextField(value, "position"),
    source: queryTextField(value, "source"),
    type: queryTextField(value, "type"),
    occasion: queryTextField(value, "occasion"),
    ...(direction !== undefined ? { direction } : {}),
    ...(search !== undefined ? { search } : {}),
  };
}

export function sujetoPasivoListQuery(value: unknown): SujetoPasivoListQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  const validity = queryTextField(value, "validity");
  const dateType = queryTextField(value, "dateType");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100) {
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  }
  if (validity !== "all" && validity !== "current" && validity !== "expired") {
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  }
  if (dateType !== "incorporation" && dateType !== "end") {
    throw new PersistenceError("REQUEST_INVALID", "El tipo de fecha no es válido.");
  }
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  const direction =
    typeof value.direction === "string" ? queryTextField(value, "direction") : undefined;
  return {
    page,
    limit,
    validity,
    dateType,
    dateFrom,
    dateTo,
    search: queryTextField(value, "search"),
    ...(direction !== undefined ? { direction } : {}),
  };
}

export function sujetoPasivoIncorporacionListQuery(
  value: unknown,
): SujetoPasivoIncorporacionListQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  const status = queryTextField(value, "status");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100) {
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  }
  if (
    status !== "" &&
    status !== "Ingresada" &&
    status !== "Aceptada" &&
    status !== "Rechazada" &&
    status !== "Finalizada"
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El estado no es válido.");
  }
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  return {
    page,
    limit,
    search: queryTextField(value, "search"),
    status,
    dateFrom,
    dateTo,
  };
}

export function dashboardAnalyticsQuery(value: unknown): DashboardAnalyticsQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const validity = stringField(value, "validity");
  if (validity !== "all" && validity !== "current" && validity !== "expired") {
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  }
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  const direction =
    typeof value.direction === "string" ? queryTextField(value, "direction") : undefined;
  return {
    validity,
    sujetoPasivo: queryTextField(value, "sujetoPasivo"),
    position: queryTextField(value, "position"),
    dateFrom,
    dateTo,
    ...(direction !== undefined ? { direction } : {}),
  };
}

export function sujetoPasivoSearchQuery(value: unknown): SujetoPasivoSearchQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La búsqueda no es válida.");
  const q = queryTextField(value, "q");
  const limit = nonNegativeIntegerField(value, "limit");
  if (q.length > 200 || limit < 1 || limit > 100) {
    throw new PersistenceError("REQUEST_INVALID", "La búsqueda no es válida.");
  }
  return { q, limit };
}

export function alertMutationItems(value: unknown): readonly AlertMutationItemRecord[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200) {
    throw new PersistenceError("REQUEST_INVALID", "Las alertas a gestionar no son válidas.");
  }
  const allowedTypes: readonly AlertTypeRecord[] = ["solicitud", "publicacion", "agenda"];
  const allowedStates: readonly AlertManagedStateRecord[] = ["leida", "pospuesta", "activa"];
  return Object.freeze(
    value.map((raw) => {
      if (!isRecord(raw)) {
        throw new PersistenceError("REQUEST_INVALID", "El elemento de alerta no es válido.");
      }
      const type = stringField(raw, "type") as AlertTypeRecord;
      if (!allowedTypes.includes(type)) {
        throw new PersistenceError("REQUEST_INVALID", "El tipo de alerta no es válido.");
      }
      const requestId = stringField(raw, "requestId");
      if (requestId.length > 64) {
        throw new PersistenceError(
          "REQUEST_INVALID",
          "El identificador de solicitud no es válido.",
        );
      }
      const state = nullableStringField(raw, "state") as AlertManagedStateRecord | null;
      if (state !== null && !allowedStates.includes(state)) {
        throw new PersistenceError("REQUEST_INVALID", "El estado de alerta no es válido.");
      }
      const snoozedUntil =
        raw.snoozedUntil === undefined ? undefined : nullableStringField(raw, "snoozedUntil");
      if (
        snoozedUntil !== undefined &&
        snoozedUntil !== null &&
        !/^\d{4}-\d{2}-\d{2}$/.test(snoozedUntil)
      ) {
        throw new PersistenceError("REQUEST_INVALID", "La fecha de postergación no es válida.");
      }
      if (state === "pospuesta" && !snoozedUntil) {
        throw new PersistenceError(
          "REQUEST_INVALID",
          "Debes indicar la fecha hasta la cual posponer la alerta.",
        );
      }
      return Object.freeze({
        type,
        requestId,
        state,
        ...(snoozedUntil !== undefined ? { snoozedUntil } : {}),
      });
    }),
  );
}
