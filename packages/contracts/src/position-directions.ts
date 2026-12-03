/** Clave canónica reservada para agrupar cargos asociados a comisiones evaluadoras. */
export const EVALUATION_COMMITTEE_KEY = "__comisiones_evaluadoras__";
/** Etiqueta legible asociada al grupo de comisiones evaluadoras. */
export const EVALUATION_COMMITTEE_LABEL = "Comisiones Evaluadoras";

/** Metadatos normalizados de unidad o rol derivados de una cadena de cargo. */
export interface PositionDirectionInfo {
  readonly key: string;
  readonly label: string;
  readonly acronyms: readonly string[];
}

/** Opción de filtro para selectores de dirección o unidad con metadatos de búsqueda. */
export interface DirectionCatalogOption {
  readonly value: string;
  readonly label: string;
  /** Resumen con siglas principales y cantidad de variantes agrupadas. */
  readonly hint: string;
  /** Cadena concatenada de siglas y variantes textuales para búsqueda incremental. */
  readonly keywords: string;
  readonly variantCount: number;
}

const STOPWORDS_FOR_ACRONYMS = new Set(["de", "del", "la", "las", "los", "y", "e", "en", "para"]);
// Excluye marcadores de calidad entre paréntesis para no confundirlos con siglas de unidad.
const IGNORED_PARENS_TOKENS = new Set(["S", "R", "I"]);

/**
 * Normaliza texto eliminando diacríticos, colapsando espacios y pasando a minúsculas.
 *
 * @param value - Cadena original.
 * @returns Texto comparable insensible a tildes y mayúsculas.
 */
export function normalizeDirectionText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Remueve el sufijo ` - Persona` cuando el campo de cargo incluye nombre de titular.
 *
 * @param rawPosition - Cadena cruda de cargo con posible sufijo separado por guion.
 * @returns Prefijo correspondiente al cargo sin el segmento final de nombre.
 */
export function stripPersonFromPosition(rawPosition: string): string {
  const trimmed = rawPosition.trim();
  if (!trimmed) return "";
  const parts = trimmed.split(" - ");
  if (parts.length > 1) {
    return parts.slice(0, -1).join(" - ").trim();
  }
  return trimmed;
}

function extractParentheticalAcronyms(text: string): string[] {
  const found: string[] = [];
  const pattern = /\(([A-ZÁÉÍÓÚÑ0-9]{2,12})\)/g;
  for (const match of text.matchAll(pattern)) {
    const token = match[1]?.trim();
    if (token && !IGNORED_PARENS_TOKENS.has(token) && !found.includes(token)) {
      found.push(token);
    }
  }
  return found;
}

function removeQualityAndShortParenMarkers(text: string): string {
  return text
    .replace(/\([^)]{1,12}\)/g, " ")
    .replace(
      /\b(?:subrogantes?|suplentes?|interin[oa]s?|titulares?|en\s+comisi[oó]n\s+de\s+servicios?)\b/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .replace(/^[\s\-/,]+|[\s\-/,]+$/g, "")
    .trim();
}

function deriveDirectionInitialism(label: string): string[] {
  const words = normalizeDirectionText(label)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 0 && !STOPWORDS_FOR_ACRONYMS.has(word));
  if (words.length < 2) return [];
  const acronym = words
    .map((word) => word[0] ?? "")
    .join("")
    .toUpperCase();
  return acronym.length >= 2 && acronym.length <= 8 ? [acronym] : [];
}

// Unifica variantes flexionadas de género bajo un mismo comodín para agrupar roles equivalentes.
function neutralizeSpanishRoleToken(token: string): string {
  if (token.length <= 3) return token;
  if (/(?:ora|or)$/.test(token)) return token.replace(/(?:ora|or)$/, "or*");
  if (/(?:jefa|jefe)$/.test(token)) return token.replace(/(?:jefa|jefe)$/, "jef*");
  if (/(?:jueza|juez)$/.test(token)) return token.replace(/(?:jueza|juez)$/, "juez*");
  if (/(?:aria|ario)$/.test(token)) return token.replace(/(?:aria|ario)$/, "ari*");
  if (/(?:ada|ado)$/.test(token)) return token.replace(/(?:ada|ado)$/, "ad*");
  if (/(?:ida|ido)$/.test(token)) return token.replace(/(?:ida|ido)$/, "id*");
  if (/(?:era|ero)$/.test(token)) return token.replace(/(?:era|ero)$/, "er*");
  if (/(?:iva|ivo)$/.test(token)) return token.replace(/(?:iva|ivo)$/, "iv*");
  if (/(?:ica|ico)$/.test(token)) return token.replace(/(?:ica|ico)$/, "ic*");
  return token;
}

function formatUnitDisplayCase(unit: string): string {
  const trimmed = unit.trim();
  if (!trimmed) return "";
  return trimmed[0] ? `${trimmed[0].toUpperCase()}${trimmed.slice(1)}` : trimmed;
}

/**
 * Determina si un cargo o código de proceso corresponde a una comisión evaluadora.
 *
 * @param rawPosition - Descripción textual del cargo.
 * @param procurementCode - Código externo asociado a procesos de compra, si existe.
 * @returns `true` si coincide con patrones numéricos o textuales de evaluación.
 */
export function isEvaluationCommitteePosition(
  rawPosition: string | null | undefined,
  procurementCode?: string | null | undefined,
): boolean {
  if (procurementCode && procurementCode.trim().length > 0) return true;
  if (!rawPosition) return false;
  const trimmed = rawPosition.trim();
  if (!trimmed) return false;
  if (/\b\d{2,6}-\d{1,6}-[A-Z0-9]{2,6}\b/i.test(trimmed)) return true;
  if (/^\s*\d{2,6}-\d+/.test(trimmed)) return true;
  if (/\b2770-\d+/i.test(trimmed)) return true;
  const plain = normalizeDirectionText(trimmed);
  return (
    plain.includes("comision evaluadora") ||
    plain.includes("comisiones evaluadoras") ||
    plain.includes("comision de evaluacion")
  );
}

/**
 * Clasifica una cadena de cargo en una clave canónica de unidad/rol, etiqueta y siglas.
 *
 * @param rawPosition - Nombre crudo del cargo.
 * @param procurementCode - Código opcional de licitación o proceso.
 * @returns Metadatos de agrupación o `null` si la entrada está vacía o es `"no definido"`.
 */
export function classifyPositionDirection(
  rawPosition: string | null | undefined,
  procurementCode?: string | null | undefined,
): PositionDirectionInfo | null {
  const rawTrimmed = rawPosition?.trim() ?? "";
  if (!rawTrimmed && !procurementCode?.trim()) return null;

  if (isEvaluationCommitteePosition(rawTrimmed, procurementCode)) {
    return {
      key: EVALUATION_COMMITTEE_KEY,
      label: EVALUATION_COMMITTEE_LABEL,
      acronyms: ["2770"],
    };
  }

  const base = stripPersonFromPosition(rawTrimmed);
  if (!base) return null;

  const acronymsFromParens = extractParentheticalAcronyms(base);
  const prettyClean = removeQualityAndShortParenMarkers(base);
  const plainClean = normalizeDirectionText(prettyClean);
  if (!plainClean || plainClean === "no definido") return null;

  if (/^alcald(?:e|esa)(?:\s|$)/.test(plainClean)) {
    return {
      key: "unidad:alcaldia",
      label: "Alcaldía",
      acronyms: acronymsFromParens,
    };
  }

  if (/^concejal(?:a|es)?(?:\s|$)/.test(plainClean)) {
    return {
      key: "unidad:concejalia",
      label: "Concejal / Concejala",
      acronyms: acronymsFromParens,
    };
  }

  if (/^administrador(?:a)?\s+municipal(?:\s|$)/.test(plainClean)) {
    return {
      key: "unidad:administracion_municipal",
      label: "Administración Municipal",
      acronyms: acronymsFromParens,
    };
  }

  if (/^secretari[oa]\s+municipal(?:\s|$)/.test(plainClean)) {
    return {
      key: "unidad:secretaria_municipal",
      label: "Secretaría Municipal",
      acronyms: acronymsFromParens,
    };
  }

  const subDirMatch =
    /^(?:sub[\s-]*direcci[oó]n|sub[\s-]*director(?:a)?)(?:\s+(?:ejecutiv[oa]|general|municipal))?(?:\s+(?:de|del|de\s+la|de\s+los|de\s+las))?\s+(.+)$/i.exec(
      prettyClean,
    );
  if (subDirMatch?.[1]) {
    const cleanedUnit =
      subDirMatch[1]
        .replace(/^sub[\s-]*direcci[oó]n(?:\s+(?:de|del|de\s+la|de\s+los|de\s+las))?\s+/i, "")
        .trim() || subDirMatch[1];
    const unitPretty = formatUnitDisplayCase(cleanedUnit);
    const unitPlain = normalizeDirectionText(unitPretty);
    const label = `Subdirección de ${unitPretty}`;
    const acronyms = [...new Set([...acronymsFromParens, ...deriveDirectionInitialism(label)])];
    return {
      key: `subdir:${unitPlain}`,
      label,
      acronyms,
    };
  }

  const dirMatch =
    /^(?:direcci[oó]n|director(?:a)?)(?:\s+(?:ejecutiv[oa]|general|municipal))?(?:\s+(?:de|del|de\s+la|de\s+los|de\s+las))?\s+(.+)$/i.exec(
      prettyClean,
    );
  if (dirMatch?.[1]) {
    const cleanedUnit =
      dirMatch[1]
        .replace(/^direcci[oó]n(?:\s+(?:de|del|de\s+la|de\s+los|de\s+las))?\s+/i, "")
        .trim() || dirMatch[1];
    const unitPretty = formatUnitDisplayCase(cleanedUnit);
    const unitPlain = normalizeDirectionText(unitPretty);
    const label = `Dirección de ${unitPretty}`;
    const acronyms = [...new Set([...acronymsFromParens, ...deriveDirectionInitialism(label)])];
    return {
      key: `dir:${unitPlain}`,
      label,
      acronyms,
    };
  }

  const chiefMatch =
    /^(?:jefatura|jef[ea])(?:\s+(?:de|del|de\s+la|de\s+los|de\s+las))?\s+(.+)$/i.exec(prettyClean);
  if (chiefMatch?.[1]) {
    const unitPretty = formatUnitDisplayCase(chiefMatch[1]);
    const unitPlain = normalizeDirectionText(unitPretty);
    const label = `Jefatura de ${unitPretty}`;
    return {
      key: `jef:${unitPlain}`,
      label,
      acronyms: [...new Set([...acronymsFromParens, ...deriveDirectionInitialism(label)])],
    };
  }

  const chargeMatch = /^encargad[oa](?:\s+(?:de|del|de\s+la|de\s+los|de\s+las))?\s+(.+)$/i.exec(
    prettyClean,
  );
  if (chargeMatch?.[1]) {
    const unitPretty = formatUnitDisplayCase(chargeMatch[1]);
    const unitPlain = normalizeDirectionText(unitPretty);
    return {
      key: `enc:${unitPlain}`,
      label: `Encargado/a de ${unitPretty}`,
      acronyms: acronymsFromParens,
    };
  }

  const canonicalTokens = plainClean.split(/\s+/).map(neutralizeSpanishRoleToken).join(" ");
  return {
    key: `rol:${canonicalTokens}`,
    label: formatUnitDisplayCase(prettyClean),
    acronyms: acronymsFromParens,
  };
}

/**
 * Resuelve un texto libre o clave prefijada hacia su clave canónica de filtro de dirección.
 *
 * @param directionInput - Clave seleccionada (`dir:...`, `subdir:...`, etc.) o texto de búsqueda.
 * @returns Clave normalizada lista para comparación contra cargos clasificados.
 */
export function resolveDirectionKeyFilter(directionInput: string): string {
  const trimmed = directionInput.trim();
  if (!trimmed) return "";
  if (trimmed === EVALUATION_COMMITTEE_KEY || /^(?:unidad|dir|subdir|jef|enc|rol):/.test(trimmed)) {
    return trimmed;
  }
  return classifyPositionDirection(trimmed)?.key ?? normalizeDirectionText(trimmed);
}

/**
 * Agrupa una lista cruda de cargos en opciones deduplicadas y ordenadas alfabéticamente.
 *
 * @param positions - Cadenas crudas de cargo provenientes del catálogo.
 * @returns Opciones con etiqueta representativa, pista de conteo y palabras clave de búsqueda.
 */
export function buildDirectionCatalogOptions(
  positions: ReadonlyArray<string>,
): ReadonlyArray<DirectionCatalogOption> {
  const groups = new Map<
    string,
    {
      label: string;
      acronyms: Set<string>;
      variants: Set<string>;
    }
  >();

  for (const rawPos of positions) {
    const trimmed = rawPos.trim();
    if (!trimmed) continue;
    const classified = classifyPositionDirection(trimmed);
    if (!classified) continue;

    const existing = groups.get(classified.key);
    if (existing) {
      for (const acr of classified.acronyms) existing.acronyms.add(acr);
      existing.variants.add(trimmed);
      if (
        // Prefiere la variante más concisa y con tildes como etiqueta canónica visible del grupo.
        classified.label.length < existing.label.length ||
        (/[áéíóúñÁÉÍÓÚÑ]/.test(classified.label) && !/[áéíóúñÁÉÍÓÚÑ]/.test(existing.label))
      ) {
        existing.label = classified.label;
      }
      continue;
    }

    groups.set(classified.key, {
      label: classified.label,
      acronyms: new Set(classified.acronyms),
      variants: new Set([trimmed]),
    });
  }

  return [...groups.entries()]
    .sort(([keyA, groupA], [keyB, groupB]) => {
      if (keyA === EVALUATION_COMMITTEE_KEY) return 1;
      if (keyB === EVALUATION_COMMITTEE_KEY) return -1;
      return groupA.label.localeCompare(groupB.label, "es");
    })
    .map(([value, group]) => {
      const acronyms = [...group.acronyms].sort((a, b) => a.localeCompare(b, "es"));
      const count = group.variants.size;
      const countText =
        value === EVALUATION_COMMITTEE_KEY
          ? `${count} ${count === 1 ? "comisión / código 2770" : "comisiones / códigos 2770"}`
          : `${count} ${count === 1 ? "cargo registrado" : "cargos registrados"}`;
      const acronymHint =
        value === EVALUATION_COMMITTEE_KEY
          ? "2770"
          : acronyms
              .filter((acr) => !group.label.toUpperCase().includes(acr))
              .slice(0, 2)
              .join(", ");
      const hint = acronymHint ? `${acronymHint} · ${countText}` : countText;
      const keywords = [...acronyms, ...group.variants].join(" ");
      return {
        value,
        label: group.label,
        hint,
        keywords,
        variantCount: count,
      };
    });
}
