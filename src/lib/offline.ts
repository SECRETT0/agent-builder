import type { Connection } from "./types";

/** True when a URL points at this machine (localhost, 127.0.0.0/8, ::1). */
export function isLoopbackUrl(url: string): boolean {
  try {
    return isLoopbackHost(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

/**
 * What would make an agent reach beyond this machine. Offline mode refuses to run an agent
 * while this list is not empty. A stdio server is a program running as you, so it only
 * counts as offline when it runs in the sandbox with network cut.
 */
export function offlineViolations(p: {
  provider: string;
  /** The provider's server address if it is a local provider (Ollama, OpenAI-compatible), else null. */
  localUrl: string | null;
  connections: Pick<Connection, "name" | "transport" | "url" | "sandbox">[];
}): string[] {
  const out: string[] = [];
  if (p.localUrl === null) out.push(`The model provider "${p.provider}" is a cloud service. Offline mode only allows a local model server (Ollama or an OpenAI-compatible one) on this computer.`);
  else if (!isLoopbackUrl(p.localUrl)) out.push(`The "${p.provider}" model server is configured at ${p.localUrl}, which is not this computer.`);
  for (const c of p.connections) {
    if (c.transport === "http") {
      if (!isLoopbackUrl(c.url)) out.push(`Connection "${c.name}" talks to ${c.url}, which is not this computer.`);
    } else if (!c.sandbox.enabled) {
      out.push(`Connection "${c.name}" runs a program without the sandbox, so it could use the network. Turn on its sandbox with network off.`);
    } else if (c.sandbox.network) {
      out.push(`Connection "${c.name}" runs in the sandbox with network allowed. Turn its network off.`);
    }
  }
  return out;
}
