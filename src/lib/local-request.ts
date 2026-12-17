const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const hostname = (host: string) => (host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0]).toLowerCase();

/**
 * The app has no login, so the chat API only serves requests that are addressed to this
 * machine (blocks DNS rebinding) and, when a browser says where it came from, come from
 * this app's own page (blocks other websites posting to localhost).
 */
export function isLocalRequest(headers: Headers): boolean {
  const host = headers.get("host");
  if (!host || !LOOPBACK.has(hostname(host))) return false;
  const origin = headers.get("origin");
  if (!origin) return true; // non-browser clients such as curl
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}
