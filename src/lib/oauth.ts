import http from "node:http";
import { auth, extractWWWAuthenticateParams } from "@modelcontextprotocol/sdk/client/auth.js";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import type { Db } from "./db";
import * as repo from "./repo";
import { offlineViolations } from "./offline";
import { isOffline } from "./offline-service";
import { CALLBACK_PORT, CALLBACK_URL } from "./oauth-callback";
import { InteractiveSignIn } from "./oauth-provider";
import { dropPooledClient } from "./mcp";

export { SignInRequiredError } from "./oauth-provider";
export { forgetSignIn, isSignedIn } from "./oauth-store";

const SIGN_IN_TIMEOUT_MS = 5 * 60_000;

/** Ask the server, without credentials, where its login details are. Most say so in the 401 response. */
async function discoverHints(url: string, signal: AbortSignal) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "agent-builder", version: "0.1.0" } },
    }),
    signal,
  });
  await res.body?.cancel();
  return res.status === 401 ? extractWWWAuthenticateParams(res) : {};
}

const page = (text: string) =>
  `<!doctype html><meta charset="utf-8"><title>Agent Builder</title><p style="font:16px system-ui;margin:3rem">${text}</p>`;

/** Listen on this computer only, for the single request the login page sends back. */
async function listenForCode(signIn: InteractiveSignIn, signal: AbortSignal) {
  let settle!: { resolve: (code: string) => void; reject: (e: Error) => void };
  const code = new Promise<string>((resolve, reject) => { settle = { resolve, reject }; });
  code.catch(() => {}); // may reject before anyone awaits it

  const handler: http.RequestListener = (req, res) => {
    const url = new URL(req.url ?? "/", CALLBACK_URL);
    const reply = (status: number, text: string) => {
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", connection: "close", "referrer-policy": "no-referrer" });
      res.end(page(text));
    };
    if (req.method !== "GET" || url.pathname !== "/oauth/callback") return reply(404, "Not found.");
    // Anything without our one-time state didn't come from the login we started: ignore it.
    if (!signIn.stateMatches(url.searchParams.get("state"))) return reply(400, "This sign-in link is not valid. Start again from the terminal.");
    const error = url.searchParams.get("error");
    const value = url.searchParams.get("code");
    if (error || !value) {
      reply(400, "Sign-in was not completed. You can close this tab and go back to the terminal.");
      const why = url.searchParams.get("error_description") ?? error ?? "no code was returned";
      return settle.reject(new Error(`The service refused the sign-in: ${why.replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 300)}`));
    }
    reply(200, "Signed in. You can close this tab and go back to the terminal.");
    settle.resolve(value);
  };

  // "localhost" can mean either address, so take both; IPv6 may not exist.
  const servers: http.Server[] = [];
  const close = () => { for (const s of servers) { s.close(); s.closeAllConnections(); } };
  for (const host of ["127.0.0.1", "::1"]) {
    const server = http.createServer(handler);
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(CALLBACK_PORT, host, resolve);
      });
      servers.push(server);
    } catch (e) {
      const errno = (e as NodeJS.ErrnoException).code;
      if (host === "::1" && (errno === "EADDRNOTAVAIL" || errno === "EAFNOSUPPORT")) continue;
      close();
      if (errno === "EADDRINUSE") throw new Error(`Port ${CALLBACK_PORT} is in use, so the sign-in can't finish. Is another sign-in still open?`);
      throw e;
    }
  }
  signal.addEventListener("abort", () => settle.reject(signal.reason as Error), { once: true });
  if (signal.aborted) settle.reject(signal.reason as Error);
  return { code, close };
}

/**
 * Sign in to a connection. Calls `onUrl` with the service's login page for the caller to print
 * or open, waits for the browser to come back to localhost, and saves the tokens. Refuses in
 * offline mode. A failed or abandoned sign-in leaves any earlier one working.
 */
export async function authorizeConnection(
  db: Db,
  connectionId: string,
  o: { onUrl: (url: string) => void | Promise<void>; signal?: AbortSignal; timeoutMs?: number },
): Promise<void> {
  const conn = repo.getConnection(db, connectionId);
  if (!conn) throw new Error("Connection not found");
  if (conn.transport !== "http" || !conn.oauth) throw new Error(`"${conn.name}" doesn't use a browser sign-in.`);
  if (isOffline(db)) {
    const v = offlineViolations({ provider: "ollama", localUrl: "http://localhost", connections: [conn] });
    if (v.length) throw new Error(`Offline mode is on. ${v.join(" ")}`);
  }

  const timeoutMs = o.timeoutMs ?? SIGN_IN_TIMEOUT_MS;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(new Error(`Sign-in to "${conn.name}" timed out after ${Math.round(timeoutMs / 1000)} seconds.`)), timeoutMs);
  const signal = o.signal ? AbortSignal.any([abort.signal, o.signal]) : abort.signal;
  const fetchFn = (url: string | URL, init?: RequestInit) => fetch(url, { ...init, signal });

  const signIn = new InteractiveSignIn({ ...conn, oauth: conn.oauth });
  let listener: Awaited<ReturnType<typeof listenForCode>> | undefined;
  try {
    listener = await listenForCode(signIn, signal);
    const { resourceMetadataUrl, scope: advertised } = await discoverHints(conn.url, signal);
    const options = { serverUrl: conn.url, resourceMetadataUrl, scope: conn.oauth.scope || advertised, fetchFn };
    await auth(signIn, options);
    if (!signIn.authorizationUrl) throw new Error(`"${conn.name}" did not offer a login page.`);
    await o.onUrl(signIn.authorizationUrl.href);
    const code = await listener.code;
    await auth(signIn, { ...options, authorizationCode: code });
  } finally {
    clearTimeout(timer);
    listener?.close();
  }
  await dropPooledClient(conn.id); // reconnect with the new tokens
}
