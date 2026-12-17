// Día exacto del solsticio de junio registrado por año en la tabla de referencia (20 o 21).
const SOLSTICIO_INDIGENA_MAP: Readonly<Record<number, number>> = {
  2021: 21,
  2022: 21,
  2023: 21,
  2024: 20,
  2025: 20,
  2026: 21,
  2027: 21,
  2028: 20,
  2029: 21,
  2030: 21,
};

/** Par mes/día en calendario gregoriano UTC para identificar un feriado anual. */
export interface ChileHolidayMonthDay {
  /** Índice de mes base cero (`0` = enero, `11` = diciembre). */
  readonly m: number;
  /** Día del mes (`1..31`). */
  readonly d: number;
}

const MAX_CACHED_HOLIDAY_YEARS = 512;
const holidaysCache = new Map<number, readonly ChileHolidayMonthDay[]>();
const holidayKeysCache = new Map<number, ReadonlySet<number>>();
const lastBusinessDayOfMonthCache = new Map<number, number>();

function encodeHolidayKey(month: number, day: number): number {
  return month * 32 + day;
}

/**
 * Calcula todos los días inhábiles del calendario de feriados en Chile para un año dado.
 *
 * @param y - Año completo de 4 dígitos.
 * @returns Colección de pares mes/día en formato UTC incluyendo feriados fijos, móviles y traslados.
 */
export function getChileHolidaysForYear(y: number): readonly ChileHolidayMonthDay[] {
  const cached = Number.isSafeInteger(y) ? holidaysCache.get(y) : undefined;
  if (cached) return cached;
  const holidays: ChileHolidayMonthDay[] = [
    { m: 0, d: 1 },
    { m: 4, d: 1 },
    { m: 4, d: 21 },
    { m: 6, d: 16 },
    { m: 7, d: 15 },
    { m: 8, d: 18 },
    { m: 8, d: 19 },
    { m: 10, d: 1 },
    { m: 11, d: 8 },
    { m: 11, d: 25 },
  ];
  if (y >= 2017) {
    if (new Date(Date.UTC(y, 0, 1)).getUTCDay() === 0) holidays.push({ m: 0, d: 2 });
    if (new Date(Date.UTC(y, 8, 18)).getUTCDay() === 6) holidays.push({ m: 8, d: 17 });
  }
  if (y >= 2007) {
    const sep18Day = new Date(Date.UTC(y, 8, 18)).getUTCDay();
    if (sep18Day === 2) holidays.push({ m: 8, d: 17 });
    else if (sep18Day === 3) holidays.push({ m: 8, d: 20 });
  }
  if (y >= 2021) {
    holidays.push({ m: 5, d: SOLSTICIO_INDIGENA_MAP[y] ?? 21 });
  }
  // Algoritmo gregoriano anónimo para calcular Domingo de Resurrección y derivar Viernes/Sábado Santo.
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const dRes = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - dRes - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const mRes = Math.floor((a + 11 * h + 22 * l) / 451);
  const monthRes = Math.floor((h + l - 7 * mRes + 114) / 31);
  const dayRes = ((h + l - 7 * mRes + 114) % 31) + 1;
  const resurreccion = new Date(Date.UTC(y, monthRes - 1, dayRes));
  const viernesSanto = new Date(resurreccion.getTime());
  viernesSanto.setUTCDate(resurreccion.getUTCDate() - 2);
  const sabadoSanto = new Date(resurreccion.getTime());
  sabadoSanto.setUTCDate(resurreccion.getUTCDate() - 1);
  holidays.push(
    { m: viernesSanto.getUTCMonth(), d: viernesSanto.getUTCDate() },
    { m: sabadoSanto.getUTCMonth(), d: sabadoSanto.getUTCDate() },
  );
  const resolveMovableHoliday = (origMonth: number, origDay: number): ChileHolidayMonthDay => {
    const origDate = new Date(Date.UTC(y, origMonth, origDay));
    const dayOfWeek = origDate.getUTCDay();
    if (dayOfWeek === 2 || dayOfWeek === 3) {
      origDate.setUTCDate(origDate.getUTCDate() - (dayOfWeek === 2 ? 1 : 2));
    } else if (dayOfWeek === 4) {
      origDate.setUTCDate(origDate.getUTCDate() + 4);
    }
    return { m: origDate.getUTCMonth(), d: origDate.getUTCDate() };
  };
  holidays.push(resolveMovableHoliday(5, 29));
  holidays.push(resolveMovableHoliday(9, 12));
  const evanDayOfWeek = new Date(Date.UTC(y, 9, 31)).getUTCDay();
  if (evanDayOfWeek === 2) holidays.push({ m: 9, d: 27 });
  else if (evanDayOfWeek === 3) holidays.push({ m: 10, d: 2 });
  else holidays.push({ m: 9, d: 31 });
  const frozen = Object.freeze(holidays.map((item) => Object.freeze({ m: item.m, d: item.d })));
  if (Number.isSafeInteger(y)) {
    if (holidaysCache.size >= MAX_CACHED_HOLIDAY_YEARS) {
      const oldestYear = holidaysCache.keys().next().value;
      if (oldestYear !== undefined) {
        holidaysCache.delete(oldestYear);
        holidayKeysCache.delete(oldestYear);
      }
    }
    holidaysCache.set(y, frozen);
    holidayKeysCache.set(y, new Set(frozen.map((item) => encodeHolidayKey(item.m, item.d))));
  }
  return frozen;
}

/**
 * Verifica si una fecha UTC coincide con algún feriado del año correspondiente.
 *
 * @param date - Instancia `Date` evaluada en UTC.
 * @returns `true` cuando corresponde a un feriado válido; `false` en caso contrario o fecha inválida.
 */
export function isChileanHoliday(date: Date): boolean {
  if (Number.isNaN(date.getTime())) return false;
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();
  if (!Number.isSafeInteger(y)) {
    return getChileHolidaysForYear(y).some((h) => h.m === m && h.d === d);
  }
  let keys = holidayKeysCache.get(y);
  if (!keys) {
    getChileHolidaysForYear(y);
    keys = holidayKeysCache.get(y);
  }
  return keys ? keys.has(encodeHolidayKey(m, d)) : false;
}

/**
 * Parsea el prefijo `YYYY-MM-DD` de una cadena como fecha UTC pura a medianoche.
 *
 * @param value - Cadena ISO de fecha o fecha-hora opcional.
 * @returns Objeto `Date` UTC válido o `null` si el formato o día calendario no existen (ej. 30 de febrero).
 */
export function parseIsoDateAsUtc(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const year = Number.parseInt(match[1] ?? "0", 10);
  const month = Number.parseInt(match[2] ?? "1", 10) - 1;
  const day = Number.parseInt(match[3] ?? "1", 10);
  const date = new Date(Date.UTC(year, month, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * Suma una cantidad de días hábiles (excluyendo fines de semana y feriados) a partir de una fecha ISO.
 *
 * @param dateString - Fecha inicial en formato ISO `YYYY-MM-DD`.
 * @param businessDays - Cantidad de días hábiles a avanzar.
 * @returns Fecha resultante en UTC o `null` si la fecha de entrada es inválida.
 */
export function addChileanBusinessDaysFromIso(dateString: string, businessDays = 3): Date | null {
  const start = parseIsoDateAsUtc(dateString);
  if (!start) return null;
  const date = new Date(start.getTime());
  let addedDays = 0;
  while (addedDays < businessDays) {
    date.setUTCDate(date.getUTCDate() + 1);
    const dayOfWeek = date.getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6 && !isChileanHoliday(date)) {
      addedDays += 1;
    }
  }
  return date;
}

/**
 * Calcula la diferencia firmada en días hábiles entre dos fechas UTC.
 *
 * @param date1 - Fecha de origen.
 * @param date2 - Fecha de destino.
 * @returns Cantidad positiva si `date2 > date1`, negativa si `date1 > date2` o `0` si son iguales.
 */
export function getChileanBusinessDaysDiff(date1: Date, date2: Date): number {
  const d1 = new Date(Date.UTC(date1.getUTCFullYear(), date1.getUTCMonth(), date1.getUTCDate()));
  const d2 = new Date(Date.UTC(date2.getUTCFullYear(), date2.getUTCMonth(), date2.getUTCDate()));
  if (d1.getTime() === d2.getTime()) return 0;
  const start = d1 < d2 ? d1 : d2;
  const end = d1 < d2 ? d2 : d1;
  let count = 0;
  let iterations = 0;
  const cur = new Date(start.getTime());
  // Tope de seguridad (~15 años) para acotar el bucle ante fechas extremas ingresadas por datos sucios.
  while (cur < end && iterations < 5500) {
    cur.setUTCDate(cur.getUTCDate() + 1);
    const dayOfWeek = cur.getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6 && !isChileanHoliday(cur)) {
      count += 1;
    }
    iterations += 1;
  }
  return d1 < d2 ? count : -count;
}

/**
 * Calcula la diferencia en días hábiles a partir de dos cadenas de fecha ISO.
 *
 * @param fromDate - Fecha inicial en formato ISO.
 * @param toDate - Fecha final en formato ISO.
 * @returns Diferencia firmada de días hábiles o `null` si alguna fecha es inválida.
 */
export function diffIsoChileanBusinessDays(
  fromDate: string | null | undefined,
  toDate: string | null | undefined,
): number | null {
  const start = parseIsoDateAsUtc(fromDate);
  const end = parseIsoDateAsUtc(toDate);
  if (!start || !end) return null;
  return getChileanBusinessDaysDiff(start, end);
}

/**
 * Obtiene el último día hábil calendario dentro de un mes y año específicos.
 *
 * @param year - Año completo.
 * @param month - Mes base cero (`0`..`11`).
 * @returns Fecha UTC del último día hábil del mes.
 */
export function getLastChileanBusinessDayOfMonth(year: number, month: number): Date {
  const cacheKey = year * 12 + month;
  const cachedMs = Number.isSafeInteger(cacheKey)
    ? lastBusinessDayOfMonthCache.get(cacheKey)
    : undefined;
  if (cachedMs !== undefined) {
    return new Date(cachedMs);
  }
  const date = new Date(Date.UTC(year, month + 1, 0));
  while (date.getUTCMonth() === month) {
    const dayOfWeek = date.getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6 && !isChileanHoliday(date)) {
      if (Number.isSafeInteger(cacheKey)) {
        if (lastBusinessDayOfMonthCache.size >= MAX_CACHED_HOLIDAY_YEARS) {
          const oldestKey = lastBusinessDayOfMonthCache.keys().next().value;
          if (oldestKey !== undefined) lastBusinessDayOfMonthCache.delete(oldestKey);
        }
        lastBusinessDayOfMonthCache.set(cacheKey, date.getTime());
      }
      return date;
    }
    date.setUTCDate(date.getUTCDate() - 1);
  }
  return new Date(Date.UTC(year, month + 1, 0));
}

/**
 * Retrocede desde una fecha ISO hasta encontrar el día hábil más cercano (incluyéndola si ya es hábil).
 *
 * @param isoDate - Fecha límite de referencia `YYYY-MM-DD`.
 * @returns Fecha hábil en formato `YYYY-MM-DD`, o la entrada original si no pudo parsearse.
 */
export function getLatestChileanBusinessDayIso(isoDate: string): string {
  const parsed = parseIsoDateAsUtc(isoDate);
  if (!parsed) return isoDate;
  const cursor = new Date(parsed.getTime());
  // Retrocede como máximo 14 días corridos, suficiente para sortear fines de semana largos consecutivos.
  for (let step = 0; step < 14; step += 1) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6 && !isChileanHoliday(cursor)) {
      const yyyy = String(cursor.getUTCFullYear());
      const mm = String(cursor.getUTCMonth() + 1).padStart(2, "0");
      const dd = String(cursor.getUTCDate()).padStart(2, "0");
      return `${yyyy}-${mm}-${dd}`;
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return isoDate;
}
