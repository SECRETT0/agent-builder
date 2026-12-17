import { isLoopbackHost } from "./offline";

/**
 * Wraps fetch so every outbound request from the server is recorded by host and, in offline
 * mode, anything not addressed to this machine is refused before it leaves. The model
 * providers and the MCP HTTP client all use fetch. It does not see traffic from child
 * processes (stdio MCP servers: use the sandbox) or from code that uses node:http directly.
 */
export function guardFetch(
  inner: typeof fetch,
  o: { offline: () => boolean; record: (host: string, blocked: boolean) => void },
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const blocked = o.offline() && !isLoopbackHost(url.hostname);
    o.record(url.host, blocked);
    if (blocked) throw new Error(`Offline mode blocked a request to ${url.host}.`);
    return inner(input, init);
  }) as typeof fetch;
}
