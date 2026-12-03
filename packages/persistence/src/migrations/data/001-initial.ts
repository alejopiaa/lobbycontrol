import { architectureMetadata, type ImmutableMigration } from "../types.js";

export const data001Initial: ImmutableMigration = Object.freeze({
  version: 1,
  name: "001-initial-data",
  sql: architectureMetadata,
});
