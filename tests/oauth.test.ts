import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { openDb, type Db } from "@/lib/db";
import * as repo from "@/lib/repo";
import { testConnection } from "@/lib/mcp";
import { authorizeConnection } from "@/lib/oauth";
import { isSignedIn, loadSignIn, saveSignIn } from "@/lib/oauth-store";
import { StoredSignIn } from "@/lib/oauth-provider";
import { secureConnectionInput } from "@/lib/secrets";
import type { OAuthSettings } from "@/lib/types";

/** An MCP server that needs a login, and its login service, on one local port. */
async function fakeService() {
  const codes = new Map<string, { challenge: string; redirect: string }>();
  const seen = { registrations: 0, refreshes: 0, tokenRequests: [] as URLSearchParams[], basicAuth: [] as string[], hits: 0 };
  let access = "", refresh = "";
  const issue = () => ({ access_token: (access = `at-${randomUUID()}`), refresh_token: (refresh = `rt-${randomUUID()}`), token_type: "Bearer", expires_in: 3600 });
  const server = http.createServer(async (req, res) => {
    seen.hits++;
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const url = new URL(req.url!, base);
    const json = (status: number, body: unknown, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(body)); };
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString();

    // Only findable through the 401 response, like Asana's.
    if (url.pathname === "/meta/resource") return json(200, { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ["read", "write"] });
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      return json(200, {
        issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/register`,
        response_types_supported: ["code"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none", "client_secret_basic"],
      });
    }
    if (url.pathname === "/register") { seen.registrations++; return json(201, { ...JSON.parse(body), client_id: `auto-${seen.registrations}` }); }
    if (url.pathname === "/token") {
      const p = new URLSearchParams(body);
      seen.tokenRequests.push(p);
      if (req.headers.authorization) seen.basicAuth.push(Buffer.from(req.headers.authorization.slice(6), "base64").toString());
      if (p.get("grant_type") === "refresh_token") {
        if (p.get("refresh_token") !== refresh) return json(400, { error: "invalid_grant" });
        seen.refreshes++;
        return json(200, issue());
      }
      const c = codes.get(p.get("code")!);
      const ok = c && createHash("sha256").update(p.get("code_verifier")!).digest("base64url") === c.challenge && c.redirect === p.get("redirect_uri");
      return ok ? json(200, issue()) : json(400, { error: "invalid_grant" });
    }
    if (url.pathname === "/mcp") {
      if (!access || req.headers.authorization !== `Bearer ${access}`) {
        return json(401, { error: "unauthorized" }, { "www-authenticate": `Bearer resource_metadata="${base}/meta/resource"` });
      }
      const mcp = new McpServer({ name: "fake", version: "1" });
      mcp.registerTool("ping", { description: "Ping" }, async () => ({ content: [{ type: "text", text: "pong" }] }));
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await mcp.connect(transport);
      return transport.handleRequest(req, res, body ? JSON.parse(body) : undefined);
    }
    json(404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: `${base}/mcp`, seen,
    expireAccess: () => { access = "expired"; },
    revoke: () => { access = "gone"; refresh = "gone"; },
    /** What a person approving in the browser causes. */
    approve: async (login: string, tamper: (back: URL) => void = () => {}) => {
      const u = new URL(login);
      const code = randomUUID();
      codes.set(code, { challenge: u.searchParams.get("code_challenge")!, redirect: u.searchParams.get("redirect_uri")! });
      const back = new URL(u.searchParams.get("redirect_uri")!);
      back.searchParams.set("code", code);
      back.searchParams.set("state", u.searchParams.get("state")!);
      tamper(back);
      return fetch(back);
    },
    close: () => { server.close(); server.closeAllConnections(); },
  };
}

let dir: string, db: Db, service: Awaited<ReturnType<typeof fakeService>>;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ab-oauth-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  db = openDb(":memory:");
  service = await fakeService();
});
afterEach(() => {
  service.close();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

const add = (oauth: OAuthSettings | null = {}, url = service.url) =>
  repo.createConnection(db, { name: "svc", transport: "http", command: "", args: [], env: {}, url, headers: {}, oauth });
const signIn = (id: string) => authorizeConnection(db, id, { onUrl: async (u) => { await service.approve(u); } });

// A local OAuth server, a browser-free sign-in and an MCP round trip: allow for a busy machine.
describe("signing in", { timeout: 20_000 }, () => {
  it("asks_for_sign_in_before_contacting_the_server", async () => {
    await expect(testConnection(add())).rejects.toThrow(/"svc" needs you to sign in/);
    expect(service.seen.hits).toBe(0);
  });

  it("registers_signs_in_and_lists_tools", async () => {
    const c = add();
    let login = "";
    await authorizeConnection(db, c.id, { onUrl: async (u) => { login = u; await service.approve(u); } });
    expect(new URL(login).searchParams.get("scope")).toBe("read write");
    expect(new URL(login).searchParams.get("code_challenge_method")).toBe("S256");
    expect((await testConnection(c)).map((t) => t.name)).toEqual(["ping"]);
  });

  it("keeps_tokens_in_a_private_file_and_out_of_the_database", async () => {
    const c = add();
    await signIn(c.id);
    const token = loadSignIn(c.id, c.url).tokens!.access_token;
    const file = path.join(dir, "data", "oauth", `${c.id}.json`);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.stringify(db.prepare("SELECT * FROM connections").all())).not.toContain(token);
  });

  it("uses_your_own_app_and_the_requested_scope", async () => {
    const { input, moved } = secureConnectionInput(
      { name: "svc", transport: "http", command: "", args: [], env: {}, url: service.url, headers: {}, oauth: { clientId: "mine", clientSecret: "plain-words", scope: "sheets" } },
    );
    expect(moved).toEqual(["AB_SVC_OAUTH_CLIENT_SECRET"]);
    const c = repo.createConnection(db, input);
    expect(JSON.stringify(c)).not.toContain("plain-words");
    let login = "";
    await authorizeConnection(db, c.id, { onUrl: async (u) => { login = u; await service.approve(u); } });
    expect(new URL(login).searchParams.get("client_id")).toBe("mine");
    expect(new URL(login).searchParams.get("scope")).toBe("sheets");
    expect(service.seen.registrations).toBe(0);
    expect(service.seen.basicAuth).toEqual(["mine:plain-words"]);
  });

  it("sends_no_scope_when_the_service_rejects_them", async () => {
    let login = "";
    await authorizeConnection(db, add({ scope: "" }).id, { onUrl: async (u) => { login = u; await service.approve(u); } });
    expect(new URL(login).searchParams.has("scope")).toBe(false);
  });

  it("ignores_a_callback_with_the_wrong_state_and_still_accepts_the_real_one", async () => {
    const c = add();
    await authorizeConnection(db, c.id, {
      onUrl: async (u) => {
        const forged = await service.approve(u, (back) => back.searchParams.set("state", "forged"));
        expect(forged.status).toBe(400);
        expect(isSignedIn(c.id, c.url)).toBe(false);
        await service.approve(u);
      },
    });
    expect(isSignedIn(c.id, c.url)).toBe(true);
  });

  it("reports_a_refusal_without_losing_the_earlier_sign_in", async () => {
    const c = add();
    await signIn(c.id);
    await expect(authorizeConnection(db, c.id, {
      onUrl: async (u) => { await service.approve(u, (b) => { b.searchParams.delete("code"); b.searchParams.set("error", "access_denied"); }); },
    })).rejects.toThrow(/refused the sign-in: access_denied/);
    expect(await testConnection(c)).toHaveLength(1);
  });

  it("times_out_and_frees_the_port", async () => {
    const c = add();
    await expect(authorizeConnection(db, c.id, { onUrl: () => {}, timeoutMs: 200 })).rejects.toThrow(/timed out/);
    await signIn(c.id);
    expect(isSignedIn(c.id, c.url)).toBe(true);
  });

  it("refuses_in_offline_mode_before_any_request", async () => {
    repo.setSetting(db, "offline", "1");
    const c = add({}, "https://mcp.example.com/mcp");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(authorizeConnection(db, c.id, { onUrl: () => {} })).rejects.toThrow(/Offline mode is on/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("a saved sign-in", () => {
  it("refreshes_an_expired_token_and_keeps_the_new_one", async () => {
    const c = add();
    await signIn(c.id);
    const before = loadSignIn(c.id, c.url).tokens;
    service.expireAccess();
    expect(await testConnection(c)).toHaveLength(1);
    expect(service.seen.refreshes).toBe(1);
    expect(loadSignIn(c.id, c.url).tokens).not.toEqual(before);
  });

  it("asks_to_sign_in_again_when_revoked_and_never_registers_by_itself", async () => {
    const c = add();
    await signIn(c.id);
    service.revoke();
    await expect(testConnection(c)).rejects.toThrow(/needs you to sign in/);
    expect(service.seen.registrations).toBe(1);
    expect(isSignedIn(c.id, c.url)).toBe(false);
  });

  it("survives_another_process_refreshing_first", () => {
    const c = add();
    const tokens = (r: string) => ({ access_token: r, token_type: "Bearer", refresh_token: r });
    saveSignIn(c.id, { serverUrl: c.url, tokens: tokens("old") });
    const ours = new StoredSignIn({ ...c, oauth: {} });
    ours.tokens();
    saveSignIn(c.id, { serverUrl: c.url, tokens: tokens("new") });
    ours.invalidateCredentials("tokens"); // the service rejected "old"
    expect(loadSignIn(c.id, c.url).tokens?.refresh_token).toBe("new");
    ours.tokens();
    ours.invalidateCredentials("tokens"); // now it rejected "new" too
    expect(isSignedIn(c.id, c.url)).toBe(false);
  });

  it("is_never_used_for_another_address_and_goes_away_with_the_connection", async () => {
    const c = add();
    await signIn(c.id);
    expect(isSignedIn(c.id, "https://elsewhere.example/mcp")).toBe(false);
    repo.deleteConnection(db, c.id);
    expect(fs.readdirSync(path.join(dir, "data", "oauth"))).toEqual([]);
  });
});
