import path from "node:path";

/**
 * Optional OS sandbox for stdio MCP servers. A stdio server is a program running as you;
 * without this it can read your SSH keys, write anywhere you can, and reach the network.
 *
 * - Linux: bubblewrap (`bwrap`, must be installed). The filesystem is read-only, your home
 *   folder is hidden except the project folder and the Node install, /tmp is private, only
 *   the listed paths are writable, and the network is cut unless allowed.
 * - macOS: `sandbox-exec` with an equivalent profile. Apple marks sandbox-exec deprecated,
 *   and this profile has not been tested on a Mac.
 * - Windows: not supported; the connection refuses to start rather than run unsandboxed.
 */
export interface SandboxOptions {
  enabled: boolean;
  network: boolean;
  /** Relative to the project folder, or absolute. */
  writablePaths: string[];
}

export const DEFAULT_SANDBOX: SandboxOptions = { enabled: false, network: false, writablePaths: [] };

export interface SandboxContext {
  cwd: string;
  home: string;
  execDir: string;
  /** Agent Builder's own folder, when it isn't cwd: readable, so bundled servers can start. */
  packageDir?: string;
  /** Files and folders inside the project to hide from the server, e.g. .env.local and data/. */
  hideFiles?: string[];
  hideDirs?: string[];
}

const under = (child: string, parent: string) => child === parent || child.startsWith(parent + path.sep);

export function sandboxCommand(
  platform: NodeJS.Platform,
  command: string,
  args: string[],
  opts: SandboxOptions,
  ctx: SandboxContext,
): { command: string; args: string[] } {
  const writable = opts.writablePaths.map((p) => path.resolve(ctx.cwd, p));

  if (platform === "linux") {
    const a = ["--die-with-parent", "--new-session", "--unshare-all"];
    if (opts.network) a.push("--share-net");
    a.push("--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp", "--tmpfs", ctx.home);
    // Re-expose what the server needs to start: the project (node_modules, args) and Node itself.
    a.push("--ro-bind", ctx.cwd, ctx.cwd);
    if (ctx.packageDir) a.push("--ro-bind", ctx.packageDir, ctx.packageDir);
    if (under(ctx.execDir, ctx.home) || under(ctx.execDir, "/tmp")) a.push("--ro-bind", ctx.execDir, ctx.execDir);
    // Keep the app's own secrets and database away from the server.
    for (const f of ctx.hideFiles ?? []) a.push("--ro-bind", "/dev/null", f);
    for (const d of ctx.hideDirs ?? []) a.push("--tmpfs", d);
    for (const w of writable) a.push("--bind", w, w);
    a.push("--chdir", ctx.cwd, "--", command, ...args);
    return { command: "bwrap", args: a };
  }

  if (platform === "darwin") {
    const q = (p: string) => JSON.stringify(p);
    const profile = [
      "(version 1)",
      "(allow default)",
      opts.network ? "" : "(deny network*)",
      `(deny file-read* (subpath ${q(ctx.home)}))`,
      `(allow file-read* (subpath ${q(ctx.cwd)}) (subpath ${q(ctx.execDir)})${ctx.packageDir ? ` (subpath ${q(ctx.packageDir)})` : ""})`,
      ...(ctx.hideFiles ?? []).map((f) => `(deny file-read* (literal ${q(f)}))`),
      ...(ctx.hideDirs ?? []).map((d) => `(deny file-read* (subpath ${q(d)}))`),
      "(deny file-write*)",
      '(allow file-write* (subpath "/private/tmp") (subpath "/private/var/folders") (literal "/dev/null"))',
      ...writable.map((w) => `(allow file-write* (subpath ${q(w)}))`),
    ].filter(Boolean).join("\n");
    return { command: "sandbox-exec", args: ["-p", profile, command, ...args] };
  }

  throw new Error(`Sandboxing stdio servers isn't supported on ${platform === "win32" ? "Windows" : platform}. Turn the sandbox off for this connection, or run Agent Builder on Linux or macOS.`);
}
