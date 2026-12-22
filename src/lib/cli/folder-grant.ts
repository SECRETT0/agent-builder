import path from "node:path";

/**
 * "Allow changes in this folder for the rest of the chat." Asking before every write is the rule;
 * this lets the person answer once for one folder inside the sandbox, for tools of connections
 * rooted at the sandbox. Replacing a file that was there before the chat still asks.
 */
export interface FolderGrants {
  /** The folder to offer for this call, or null when it can't be granted. */
  offer(toolName: string, input: unknown): string | null;
  /** Granted earlier in this chat, and touches no file that existed before it. */
  allowed(toolName: string, input: unknown): string | null;
  grant(toolName: string, input: unknown): void;
}

/** Every path a tool call names: path, page, source/destination, paths[], files[].path, edits[].path. */
export function pathsIn(input: unknown): string[] | null {
  if (!input || typeof input !== "object") return null;
  const i = input as Record<string, unknown>;
  const out: string[] = [];
  const add = (v: unknown) => { if (typeof v === "string") out.push(v); };
  for (const k of ["path", "page", "source", "destination"]) add(i[k]);
  if (Array.isArray(i.paths)) i.paths.forEach(add);
  for (const k of ["files", "edits"]) if (Array.isArray(i[k])) for (const f of i[k] as unknown[]) add((f as { path?: unknown })?.path);
  const site = i.site as Record<string, unknown> | undefined; // save_site accepts a "site" wrapper too
  if (site && typeof site === "object") for (const k of ["files", "edits"]) if (Array.isArray(site[k])) for (const f of site[k] as unknown[]) add((f as { path?: unknown })?.path);
  return out.length ? out : null;
}

export function folderGrants(o: {
  sandbox: string;
  /** Tool-name prefixes (connection names as tools show them) of connections rooted at the sandbox. */
  prefixes: string[];
  existedBefore: (absPath: string) => boolean;
}): FolderGrants {
  const root = path.resolve(o.sandbox);
  const granted = new Set<string>(); // `${prefix}|${folder}`
  const written = new Set<string>(); // files this chat created or changed
  const prefixOf = (toolName: string) => o.prefixes.find((p) => toolName.startsWith(`${p}__`)) ?? null;

  const resolve = (toolName: string, input: unknown) => {
    const prefix = prefixOf(toolName);
    const paths = pathsIn(input);
    if (!prefix || !paths) return null;
    const abs = paths.map((p) => path.resolve(root, p));
    if (abs.some((a) => a === root || !a.startsWith(root + path.sep))) return null;
    const folders = new Set(abs.map((a) => path.relative(root, a).split(path.sep)[0]));
    if (folders.size !== 1) return null;
    const folder = [...folders][0];
    if (abs.some((a) => a === path.join(root, folder)) && abs.length === 1 && !toolName.endsWith("create_directory")) return null; // a bare file at the top
    return { prefix, folder, abs };
  };

  return {
    offer(toolName, input) {
      const r = resolve(toolName, input);
      return r ? r.folder : null;
    },
    allowed(toolName, input) {
      const r = resolve(toolName, input);
      if (!r || !granted.has(`${r.prefix}|${r.folder}`)) return null;
      if (r.abs.some((a) => o.existedBefore(a) && !written.has(a))) return null;
      r.abs.forEach((a) => written.add(a));
      return r.folder;
    },
    grant(toolName, input) {
      const r = resolve(toolName, input);
      if (!r) return;
      granted.add(`${r.prefix}|${r.folder}`);
      r.abs.forEach((a) => written.add(a));
    },
  };
}
