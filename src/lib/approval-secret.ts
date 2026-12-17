import "server-only";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DATA_DIR } from "./db";

/**
 * HMAC secret that binds tool approvals to this server, so a crafted chat history can't
 * self-approve a write. Uses TOOL_APPROVAL_SECRET if set, else a generated file in data/.
 */
export function getApprovalSecret(): string {
  if (process.env.TOOL_APPROVAL_SECRET) return process.env.TOOL_APPROVAL_SECRET;
  const file = path.join(DATA_DIR, ".approval-secret");
  if (!fs.existsSync(file)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, randomBytes(32).toString("base64"), { mode: 0o600 });
  }
  return fs.readFileSync(file, "utf8").trim();
}
