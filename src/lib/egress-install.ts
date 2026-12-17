import { getDb } from "./db";
import * as repo from "./repo";
import { guardFetch } from "./egress";
import { isOffline } from "./offline-service";

const g = globalThis as unknown as { __egressGuard?: boolean };

export function installEgressGuard() {
  if (g.__egressGuard) return;
  g.__egressGuard = true;
  globalThis.fetch = guardFetch(globalThis.fetch.bind(globalThis), {
    offline: () => isOffline(getDb()),
    record: (host, blocked) => {
      try {
        repo.recordEgress(getDb(), host, blocked);
      } catch {
        // Logging must never break a request.
      }
    },
  });
}
