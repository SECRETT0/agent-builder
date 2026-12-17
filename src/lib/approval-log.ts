import { createHmac } from "node:crypto";
import type { Db } from "./db";
import { stableJson } from "./agent-runtime";

/**
 * Every approve/deny decision, in a hash chain: each entry's HMAC covers its own fields and
 * the previous entry's hash, keyed with the approval secret. Editing, deleting or reordering
 * entries breaks verification. Someone who has the secret (data/.approval-secret or
 * TOOL_APPROVAL_SECRET) can rebuild the whole chain, so this proves the log wasn't changed
 * by anyone without that secret, not more.
 */
export interface ApprovalEntry {
  seq: number; createdAt: string; runId: string | null; toolName: string; input: unknown; approved: boolean; hash: string;
}

type Row = { seq: number; created_at: string; run_id: string | null; tool_name: string; input: string; approved: number; prev_hash: string; hash: string };

const digest = (secret: string, r: Omit<Row, "hash">) =>
  createHmac("sha256", secret)
    .update([r.seq, r.created_at, r.run_id ?? "", r.tool_name, r.input, r.approved, r.prev_hash].join("\n"))
    .digest("hex");

export function appendApproval(db: Db, secret: string, e: { runId: string | null; toolName: string; input: unknown; approved: boolean }) {
  db.transaction(() => {
    const last = db.prepare("SELECT seq, hash FROM approval_log ORDER BY seq DESC LIMIT 1").get() as { seq: number; hash: string } | undefined;
    const row = {
      seq: (last?.seq ?? 0) + 1,
      created_at: new Date().toISOString(),
      run_id: e.runId,
      tool_name: e.toolName,
      input: stableJson(e.input ?? null),
      approved: e.approved ? 1 : 0,
      prev_hash: last?.hash ?? "",
    };
    db.prepare(
      "INSERT INTO approval_log (seq, created_at, run_id, tool_name, input, approved, prev_hash, hash) VALUES (?,?,?,?,?,?,?,?)",
    ).run(row.seq, row.created_at, row.run_id, row.tool_name, row.input, row.approved, row.prev_hash, digest(secret, row));
  })();
}

export function verifyApprovalLog(db: Db, secret: string): { ok: true; entries: number } | { ok: false; entries: number; brokenAt: number } {
  const rows = db.prepare("SELECT * FROM approval_log ORDER BY seq").all() as Row[];
  let prev = "";
  let expectedSeq = 1;
  for (const r of rows) {
    if (r.seq !== expectedSeq || r.prev_hash !== prev || digest(secret, r) !== r.hash) return { ok: false, entries: rows.length, brokenAt: r.seq };
    prev = r.hash;
    expectedSeq++;
  }
  return { ok: true, entries: rows.length };
}

export function listApprovals(db: Db, limit = 100): ApprovalEntry[] {
  return (db.prepare("SELECT * FROM approval_log ORDER BY seq DESC LIMIT ?").all(limit) as Row[]).map((r) => ({
    seq: r.seq, createdAt: r.created_at, runId: r.run_id, toolName: r.tool_name, input: JSON.parse(r.input), approved: r.approved === 1, hash: r.hash,
  }));
}
