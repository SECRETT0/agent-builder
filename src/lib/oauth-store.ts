import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";

/**
 * Sign-in tokens, one file per connection in data/oauth/ (mode 600, git-ignored, hidden from
 * sandboxed servers). They are kept out of .env.local because they rotate, sometimes hourly.
 * Files are re-read on every use so that two running processes see each other's refreshes.
 */
export interface SignIn {
  /** The server these tokens were issued for. They are never used for another address. */
  serverUrl: string;
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
}

const dir = () => path.join(process.cwd(), "data", "oauth");
function fileFor(connectionId: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(connectionId)) throw new Error(`Invalid connection id "${connectionId}"`);
  return path.join(dir(), `${connectionId}.json`);
}

export function loadSignIn(connectionId: string, serverUrl: string): SignIn {
  try {
    const saved = JSON.parse(fs.readFileSync(fileFor(connectionId), "utf8")) as SignIn;
    if (saved.serverUrl === serverUrl) return saved;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT" && !(e instanceof SyntaxError)) throw e;
  }
  return { serverUrl };
}

export function saveSignIn(connectionId: string, signIn: SignIn) {
  const file = fileFor(connectionId);
  fs.mkdirSync(dir(), { recursive: true, mode: 0o700 });
  // Write then rename, so a crash or another process never sees half a file.
  const tmp = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(signIn, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export const isSignedIn = (connectionId: string, serverUrl: string) => Boolean(loadSignIn(connectionId, serverUrl).tokens);

export function forgetSignIn(connectionId: string) {
  fs.rmSync(fileFor(connectionId), { force: true });
}
