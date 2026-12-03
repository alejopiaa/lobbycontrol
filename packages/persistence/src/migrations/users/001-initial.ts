import { architectureMetadata, type ImmutableMigration } from "../types.js";

export const users001Initial: ImmutableMigration = Object.freeze({
  version: 1,
  name: "001-initial-users",
  sql: architectureMetadata,
});
