import { timingSafeEqual, randomBytes } from "node:crypto";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { CALLBACK_URL } from "./oauth-callback";
import { isLoopbackHost } from "./offline";
import { loadSignIn, saveSignIn } from "./oauth-store";
import { currentEnv } from "./secrets";
import type { Connection, OAuthSettings } from "./types";

export class SignInRequiredError extends Error {
  constructor(connectionName: string) {
    super(`"${connectionName}" needs you to sign in. Its sign-in is missing, expired or was revoked.`);
    this.name = "SignInRequiredError";
  }
}

export type SignInTarget = Pick<Connection, "id" | "name" | "url"> & { oauth: OAuthSettings };

function resolveSecret(value: string | undefined): string | undefined {
  return value?.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => {
    const v = currentEnv()[name];
    if (v === undefined) throw new Error(`${name} (the OAuth client secret) is not set in .env.local`);
    return v;
  });
}

/**
 * The sign-in saved for a connection, as the MCP client wants it. Used as-is for agents and
 * tests, where it can refresh tokens but never opens a browser: it reports that you must sign in.
 */
export class StoredSignIn implements OAuthClientProvider {
  private lastRefreshToken: string | undefined;
  constructor(protected readonly target: SignInTarget) {}

  get redirectUrl() { return CALLBACK_URL; }

  get clientMetadata(): OAuthClientMetadata {
    const { scope } = this.target.oauth;
    return {
      client_name: "Agent Builder",
      redirect_uris: [CALLBACK_URL],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      ...(scope ? { scope } : {}),
    };
  }

  private load = () => loadSignIn(this.target.id, this.target.url);

  /** The app you registered with the service yourself, if this connection uses one. */
  protected registeredApp(): OAuthClientInformationMixed | undefined {
    const { clientId, clientSecret } = this.target.oauth;
    return clientId ? { client_id: clientId, client_secret: resolveSecret(clientSecret) } : undefined;
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    return this.registeredApp() ?? this.load().client;
  }
  saveClientInformation(client: OAuthClientInformationMixed) {
    if (this.target.oauth.clientId) return;
    saveSignIn(this.target.id, { ...this.load(), client });
  }

  tokens(): OAuthTokens | undefined {
    const tokens = this.load().tokens;
    this.lastRefreshToken = tokens?.refresh_token;
    return tokens;
  }
  saveTokens(tokens: OAuthTokens) {
    saveSignIn(this.target.id, { ...this.load(), tokens });
  }

  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (scope === "verifier" || scope === "discovery") return;
    const saved = this.load();
    // Another process may have just refreshed: then ours was stale, and theirs is good.
    if (saved.tokens?.refresh_token !== this.lastRefreshToken) return;
    saveSignIn(this.target.id, { serverUrl: saved.serverUrl, client: scope === "tokens" ? saved.client : undefined });
  }

  redirectToAuthorization(_url: URL): void { throw new SignInRequiredError(this.target.name); }
  saveCodeVerifier(_verifier: string): void {}
  codeVerifier(): string { throw new SignInRequiredError(this.target.name); }
}

/** A sign-in in progress: keeps the one-time values in memory and hands the login address to the caller. */
export class InteractiveSignIn extends StoredSignIn {
  readonly expectedState = randomBytes(24).toString("base64url");
  authorizationUrl: URL | undefined;
  private verifier = "";
  private client: OAuthClientInformationMixed | undefined;

  state() { return this.expectedState; }
  /**
   * Signing in always starts over: an old token or registration can't short-circuit or break it,
   * and nothing saved is touched until the new tokens arrive.
   */
  override tokens() { return undefined; }
  override clientInformation() { return this.registeredApp() ?? this.client; }
  override saveClientInformation(client: OAuthClientInformationMixed) { this.client = client; }
  override saveTokens(tokens: OAuthTokens) {
    saveSignIn(this.target.id, { serverUrl: this.target.url, client: this.client, tokens });
  }
  override invalidateCredentials() {}
  override saveCodeVerifier(v: string) { this.verifier = v; }
  override codeVerifier() { return this.verifier; }

  override redirectToAuthorization(url: URL) {
    // The address comes from the server and will be opened in a browser, so accept web addresses only.
    if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopbackHost(url.hostname))) {
      throw new Error(`Refusing to open a login page that isn't HTTPS: ${url.protocol}//${url.host}`);
    }
    const { scope } = this.target.oauth;
    if (scope) url.searchParams.set("scope", scope);
    else if (scope === "") url.searchParams.delete("scope");
    if (url.hostname === "accounts.google.com") {
      // Without these Google issues no refresh token, and the sign-in would die after an hour.
      url.searchParams.set("access_type", "offline");
      url.searchParams.set("prompt", "consent");
    }
    this.authorizationUrl = url;
  }

  stateMatches(state: string | null) {
    const a = Buffer.from(state ?? ""), b = Buffer.from(this.expectedState);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
