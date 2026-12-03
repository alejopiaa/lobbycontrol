import { SessionApplicationService, type SessionGateway } from "@lobbycontrol/application";
import type { ResultEnvelope, SessionView } from "@lobbycontrol/contracts";

const correlationId = "11111111-1111-4111-8111-111111111111";

export const testSession: SessionView = {
  email: "persona@maipu.cl",
  displayName: "Persona Prueba",
  role: "Analista",
  representation: null,
  canPublish: false,
  expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
};

export function ok<T>(data: T): ResultEnvelope<T> {
  return { ok: true, data, correlationId };
}

export function testSessionService(overrides: Partial<SessionGateway> = {}) {
  const gateway: SessionGateway = {
    login: async () => ok(testSession),
    logout: async () => ok({ operationId: correlationId, committed: true }),
    session: async () => ok(testSession),
    extend: async () => ok({ expiresAt: new Date(Date.now() + 60 * 60_000).toISOString() }),
    directoryStatus: async () => ok({ initialized: true, state: "ready", userCount: 3 }),
    representations: async () => ok([]),
    switchRepresentation: async () => ok(testSession),
    cancel: async () => ok({ cancelled: true, committed: false }),
    ...overrides,
  };
  return new SessionApplicationService(gateway);
}
