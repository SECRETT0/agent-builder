import { describe, it, expect } from "vitest";
import { openDb } from "@/lib/db";
import { appendApproval, verifyApprovalLog, listApprovals } from "@/lib/approval-log";

const entry = (approved: boolean, tool = "fs__write_file") => ({ runId: "r1", toolName: tool, input: { path: "a" }, approved });

describe("approval log", () => {
  it("verifies_an_untouched_chain", () => {
    const db = openDb(":memory:");
    appendApproval(db, "s", entry(true));
    appendApproval(db, "s", entry(false));
    expect(verifyApprovalLog(db, "s")).toEqual({ ok: true, entries: 2 });
    expect(listApprovals(db).map((e) => e.approved)).toEqual([false, true]);
  });

  it("detects_an_edited_entry", () => {
    const db = openDb(":memory:");
    appendApproval(db, "s", entry(false));
    appendApproval(db, "s", entry(true));
    db.prepare("UPDATE approval_log SET approved=1 WHERE seq=1").run();
    expect(verifyApprovalLog(db, "s")).toMatchObject({ ok: false, brokenAt: 1 });
  });

  it("detects_a_deleted_entry", () => {
    const db = openDb(":memory:");
    for (let i = 0; i < 3; i++) appendApproval(db, "s", entry(true));
    db.prepare("DELETE FROM approval_log WHERE seq=2").run();
    expect(verifyApprovalLog(db, "s")).toMatchObject({ ok: false, brokenAt: 3 });
  });

  it("detects_a_chain_rewritten_without_the_secret", () => {
    const db = openDb(":memory:");
    appendApproval(db, "s", entry(true));
    expect(verifyApprovalLog(db, "other-secret").ok).toBe(false);
  });
});
