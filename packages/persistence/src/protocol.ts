/** Barrel del protocolo de mensajería y ejecución del worker de persistencia. */
export { executePersistenceRequest, publicPersistenceError } from "./protocol/execute-request.js";
export { parsePersistenceRequest } from "./protocol/parse-request.js";
export type { PersistenceRequest, PersistenceResponse } from "./protocol/types.js";
