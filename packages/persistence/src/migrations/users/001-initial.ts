import { architectureMetadata, type ImmutableMigration } from "../types.js";

/** Migración inicial de la base `users` para inicializar metadatos sin modificar el directorio `usuarios`. */
export const users001Initial: ImmutableMigration = Object.freeze({
  version: 1,
  name: "001-initial-users",
  sql: architectureMetadata,
});
