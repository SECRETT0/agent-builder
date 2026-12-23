import fs from "node:fs";
import path from "node:path";

const TEXT = /\.(html?|css|js|mjs|json|md|txt|csv|tsv|svg|xml|ya?ml)$/i;

/**
 * Text files under `dir` changed at or after `sinceMs`, for the self-check: at most `maxFiles`,
 * each cut to `maxBytes`. Paths are relative to `dir`. Binary files (PDF, Excel, images) are
 * left out; the checks see those through the tool results instead.
 */
export function changedTextFiles(dir: string, sinceMs: number, o: { maxFiles?: number; maxBytes?: number } = {}): { path: string; text: string }[] {
  const maxFiles = o.maxFiles ?? 30, maxBytes = o.maxBytes ?? 200_000;
  const out: { path: string; text: string; mtime: number }[] = [];
  const walk = (d: string, depth: number) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth > 0 && !e.name.startsWith(".") && e.name !== "node_modules") walk(p, depth - 1); continue; }
      if (!e.isFile() || !TEXT.test(e.name)) continue;
      const st = fs.statSync(p);
      if (st.mtimeMs + 1 < sinceMs) continue;
      const fd = fs.openSync(p, "r");
      try {
        const buf = Buffer.alloc(Math.min(st.size, maxBytes));
        fs.readSync(fd, buf, 0, buf.length, 0);
        out.push({ path: path.relative(dir, p).split(path.sep).join("/"), text: buf.toString("utf8"), mtime: st.mtimeMs });
      } finally { fs.closeSync(fd); }
    }
  };
  walk(dir, 6);
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, maxFiles).map(({ path: p, text }) => ({ path: p, text }));
}
