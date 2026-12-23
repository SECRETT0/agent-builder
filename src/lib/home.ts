import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

/**
 * Proofhand's own files (code, bundled skills, sample files) live in the package folder,
 * which `npx` may replace on any update. Your agents, keys, skills and sandbox live in a home
 * folder that updates never touch:
 *
 *   1. $PROOFHAND_HOME, or $AGENT_BUILDER_HOME (its name before Proofhand), if set
 *   2. the package folder itself, if it already has a data/ folder (a git clone used before this change)
 *   3. ~/.agent-builder, if it exists: installs from before the rename keep their agents and keys there
 *   4. ~/.proofhand
 */
export function chooseHome(pkg: string, env: NodeJS.ProcessEnv, userHome: string): string {
  const set = env.PROOFHAND_HOME?.trim() || env.AGENT_BUILDER_HOME?.trim();
  if (set) return path.resolve(set);
  if (fs.existsSync(path.join(pkg, "data"))) return pkg;
  const legacy = path.join(userHome, ".agent-builder");
  if (fs.existsSync(legacy) && !fs.existsSync(path.join(userHome, ".proofhand"))) return legacy;
  return path.join(userHome, ".proofhand");
}

const hashDir = (dir: string) => {
  const h = createHash("sha256");
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) h.update(path.relative(dir, p)).update("\0").update(fs.readFileSync(p)).update("\0");
    }
  };
  walk(dir);
  return h.digest("hex");
};

/**
 * Create the home folder and bring in bundled skills. A bundled skill is copied when it's
 * missing, and replaced by a newer bundled version only if you haven't edited your copy
 * (tracked in skills/.bundled.json). Sample files are copied once, when sandbox/ is first made.
 */
export function prepareHome(pkg: string, home: string) {
  if (path.resolve(pkg) === path.resolve(home)) return;
  fs.mkdirSync(home, { recursive: true });

  const from = path.join(pkg, "skills");
  const to = path.join(home, "skills");
  fs.mkdirSync(to, { recursive: true });
  const ledgerFile = path.join(to, ".bundled.json");
  let ledger: Record<string, string> = {};
  try { ledger = JSON.parse(fs.readFileSync(ledgerFile, "utf8")); } catch { /* first run */ }
  if (fs.existsSync(from)) {
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      if (!e.isDirectory() || !fs.existsSync(path.join(from, e.name, "SKILL.md"))) continue;
      const src = path.join(from, e.name), dst = path.join(to, e.name);
      const bundled = hashDir(src);
      if (fs.existsSync(dst)) {
        if (ledger[e.name] === bundled) continue;
        if (ledger[e.name] !== hashDir(dst)) continue; // yours, or not from us: leave it alone
        fs.rmSync(dst, { recursive: true, force: true });
      }
      fs.cpSync(src, dst, { recursive: true });
      ledger[e.name] = bundled;
    }
  }
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));

  const sandbox = path.join(home, "sandbox");
  if (!fs.existsSync(sandbox)) {
    const samples = path.join(pkg, "sandbox");
    if (fs.existsSync(samples)) fs.cpSync(samples, sandbox, { recursive: true });
    else fs.mkdirSync(sandbox);
  }
}
