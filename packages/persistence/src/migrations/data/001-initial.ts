import { architectureMetadata, type ImmutableMigration } from "../types.js";

/** Migración inicial de la base `data` para registrar metadatos arquitectónicos sin alterar tablas de negocio importadas. */
export const data001Initial: ImmutableMigration = Object.freeze({
  version: 1,
  name: "001-initial-data",
  sql: architectureMetadata,
});
