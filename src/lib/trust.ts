import type { Db } from "./db";
import * as repo from "./repo";
import { comparePins } from "./tool-pins";
import type { McpToolInfo } from "./types";

/**
 * Decide which live tools of a connection may be used. The first time a connection's tools
 * are seen they are pinned as-is (trust on first use: you just added the server). After that,
 * any tool whose definition changed, and any new tool, is held back until you accept it on
 * `agent-builder review <connection>`.
 */
export function trustTools(db: Db, connectionId: string, live: McpToolInfo[]) {
  if (!repo.hasToolPins(db, connectionId)) {
    repo.setToolPins(db, connectionId, live);
    return { trusted: live, changed: [], added: [], removed: [], firstUse: true };
  }
  return { ...comparePins(live, repo.getToolPins(db, connectionId)), firstUse: false };
}
