import type { Db } from "./db";
import * as repo from "./repo";
import { PROVIDERS } from "./providers";
import type { KeyCheck } from "./cli/setup";
import type { ProviderId } from "./types";

/**
 * `agent-builder doctor`: check the setup and say, for each problem, what to type or do.
 * Everything that touches the outside world comes in through deps, so it can be tested.
 */
export interface Finding { area: string; title: string; status: "ok" | "warn" | "fail"; detail?: string; fix?: string }

export interface DoctorDeps {
  nodeVersion: string;
  platform: NodeJS.Platform;
  home: string;
  writable: (dir: string) => boolean;
  env: Record<string, string | undefined>;
  skills: { name: string }[];
  invalidSkills: { folder: string; error: string }[];
  checkKey: (provider: ProviderId, key: string) => Promise<KeyCheck>;
  ollamaModels: () => Promise<{ models: string[]; error: string | null }>;
  onPath: (command: string) => boolean;
  signedIn: (connectionId: string, url: string) => boolean;
  approvalLogOk: () => boolean;
}

const B = "agent-builder";
/** Where to get the program a local server is started with, when it's missing. */
const INSTALL_HINTS: Record<string, string> = {
  npx: "Install Node.js from https://nodejs.org (npx comes with it).",
  node: "Install Node.js from https://nodejs.org.",
  uvx: "Install uv: https://docs.astral.sh/uv/getting-started/installation/",
  uv: "Install uv: https://docs.astral.sh/uv/getting-started/installation/",
  python: "Install Python from https://www.python.org/downloads/",
  python3: "Install Python from https://www.python.org/downloads/",
  docker: "Install Docker Desktop: https://docs.docker.com/get-docker/",
  bwrap: "Install bubblewrap: sudo apt install bubblewrap",
};

export async function runDoctor(db: Db, d: DoctorDeps): Promise<Finding[]> {
  const out: Finding[] = [];
  const add = (f: Finding) => out.push(f);

  // Basics
  const maj = Number(d.nodeVersion.split(".")[0]);
  if (maj < 22) add({ area: "Setup", title: `Node.js ${d.nodeVersion}`, status: "fail", detail: "Agent Builder needs 22 or newer.", fix: "Install the current LTS from https://nodejs.org (24 or newer)." });
  else if (maj < 24) add({ area: "Setup", title: `Node.js ${d.nodeVersion}`, status: "warn", detail: "Works, but the bundled file server officially needs 24, so npm may print an engine warning.", fix: "Optional: install Node.js 24 or newer from https://nodejs.org." });
  else add({ area: "Setup", title: `Node.js ${d.nodeVersion}`, status: "ok" });
  const w = d.writable(d.home);
  add({ area: "Setup", title: `Your folder ${d.home}`, status: w ? "ok" : "fail", fix: w ? undefined : "Make it writable, or point AGENT_BUILDER_HOME at a folder you own." });

  // Models
  const agents = repo.listAgents(db);
  const usedProviders = new Set(agents.map((a) => a.model.provider));
  const withKey = PROVIDERS.filter((p) => p.envKey && d.env[p.envKey]);
  for (const p of withKey) {
    const r = await d.checkKey(p.id, d.env[p.envKey!]!);
    if (r.ok) add({ area: "Models", title: `${p.label} key`, status: "ok" });
    else add({ area: "Models", title: `${p.label} key`, status: r.refused ? "fail" : "warn", detail: r.message, fix: r.refused ? `Get a new key and save it: ${B} setup` : "Check your internet connection, then run doctor again." });
  }
  let ollamaUp = false;
  if (usedProviders.has("ollama") || withKey.length === 0) {
    const o = await d.ollamaModels();
    ollamaUp = !o.error;
    if (o.error) {
      if (usedProviders.has("ollama")) add({ area: "Models", title: "Ollama", status: "fail", detail: `Not running: ${o.error}`, fix: "Start the Ollama app (or run: ollama serve). Install it from https://ollama.com/download." });
    } else add({ area: "Models", title: "Ollama", status: o.models.length ? "ok" : "warn", detail: o.models.length ? `installed: ${o.models.join(", ")}` : "no models", fix: o.models.length ? undefined : "Run: ollama pull qwen3" });
  }
  if (withKey.length === 0 && !ollamaUp) {
    add({ area: "Models", title: "No model set up", status: "fail", fix: `Run ${B} setup to pick a model and save its key.` });
  }

  // Agents
  const connections = repo.listConnections(db);
  for (const a of agents) {
    const problems: string[] = [];
    const p = PROVIDERS.find((x) => x.id === a.model.provider);
    if (p?.envKey && !d.env[p.envKey]) problems.push(`its model needs a ${p.label} key (${B} setup, or ${B} edit "${a.name}" --model <provider:model>)`);
    const gone = a.skills.filter((s) => !d.skills.some((x) => x.name === s));
    if (gone.length) problems.push(`missing skills: ${gone.join(", ")} (${B} edit "${a.name}" --remove-skill ${gone.join(",")})`);
    const lost = a.connectionIds.filter((id) => !connections.some((c) => c.id === id));
    if (lost.length) problems.push(`${lost.length} deleted connection(s) (${B} edit "${a.name}" --connections <names>)`);
    add({ area: "Agents", title: a.name, status: problems.length ? "fail" : "ok", detail: problems.join("; ") || undefined, fix: problems.length ? "See above." : undefined });
  }
  if (!agents.length) add({ area: "Agents", title: "No agents yet", status: "warn", fix: `Make one: ${B} new` });

  // Connections
  for (const c of connections) {
    if (c.transport === "stdio") {
      if (!d.onPath(c.command)) {
        add({ area: "Connections", title: c.name, status: "fail", detail: `"${c.command}" isn't installed or isn't on your PATH.`, fix: INSTALL_HINTS[c.command] ?? `Install ${c.command}, then: ${B} test "${c.name}"` });
        continue;
      }
      if (c.sandbox.enabled) {
        if (d.platform === "win32") { add({ area: "Connections", title: c.name, status: "fail", detail: "The sandbox isn't available on Windows.", fix: `${B} sandbox "${c.name}" off` }); continue; }
        if (d.platform === "linux" && !d.onPath("bwrap")) { add({ area: "Connections", title: c.name, status: "fail", detail: "Sandboxed, but bubblewrap isn't installed.", fix: INSTALL_HINTS.bwrap }); continue; }
      }
    } else if (c.oauth && !d.signedIn(c.id, c.url)) {
      add({ area: "Connections", title: c.name, status: "fail", detail: "Not signed in.", fix: `${B} signin "${c.name}"` });
      continue;
    }
    if (c.lastError) add({ area: "Connections", title: c.name, status: "warn", detail: `Last test failed: ${c.lastError.split("\n")[0]}`, fix: `${B} test "${c.name}"` });
    else add({ area: "Connections", title: c.name, status: c.lastTestedAt ? "ok" : "warn", fix: c.lastTestedAt ? undefined : `Not tested yet: ${B} test "${c.name}"` });
  }

  // Skills and logs
  for (const s of d.invalidSkills) add({ area: "Skills", title: s.folder, status: "fail", detail: s.error, fix: `Fix skills/${s.folder}/SKILL.md` });
  if (!d.approvalLogOk()) add({ area: "Privacy", title: "Approval log", status: "fail", detail: "An entry was edited, removed or reordered.", fix: `See ${B} approvals` });
  return out;
}
