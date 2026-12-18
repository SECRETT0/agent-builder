import "server-only";
import type { Db } from "./db";
import * as repo from "./repo";
import { offlineViolations } from "./offline";
import { localProviderUrl } from "./models";

export const isOffline = (db: Db) => repo.getSetting(db, "offline") === "1";

/** Reasons this agent (or a bare model, for probes and replays) can't run in offline mode. */
export function agentOfflineViolations(db: Db, p: { provider: string; connectionIds?: string[] }): string[] {
  const connections = (p.connectionIds ?? []).map((id) => repo.getConnection(db, id)).filter((c) => c !== null);
  return offlineViolations({ provider: p.provider, localUrl: localProviderUrl(p.provider), connections });
}

/** Throws with every reason when offline mode is on and the agent would reach the network. */
export function assertOfflineAllowed(db: Db, p: { provider: string; connectionIds?: string[] }) {
  if (!isOffline(db)) return;
  const v = agentOfflineViolations(db, p);
  if (v.length) throw new Error(`Offline mode is on. ${v.join(" ")}`);
}

