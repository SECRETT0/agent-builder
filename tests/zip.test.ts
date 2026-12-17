import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { zipFolder } from "@/lib/zip";

const hasPython = (() => { try { execFileSync("python3", ["--version"]); return true; } catch { return false; } })();

describe("zip", () => {
  it.skipIf(!hasPython)("produces_an_archive_that_unzip_extracts_unchanged", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "z-"));
    const src = path.join(dir, "plug");
    fs.mkdirSync(path.join(src, "skills/a"), { recursive: true });
    fs.writeFileSync(path.join(src, "plugin.json"), '{"name":"plug"}');
    fs.writeFileSync(path.join(src, "skills/a/SKILL.md"), "x".repeat(5000) + "é");
    const zip = path.join(dir, "out.zip");
    fs.writeFileSync(zip, zipFolder(src));
    const out = path.join(dir, "unz");
    execFileSync("python3", ["-c", "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2]); print(zipfile.ZipFile(sys.argv[1]).testzip())", zip, out]);
    expect(fs.readFileSync(path.join(out, "plug/skills/a/SKILL.md"), "utf8")).toBe("x".repeat(5000) + "é");
    expect(fs.readFileSync(path.join(out, "plug/plugin.json"), "utf8")).toBe('{"name":"plug"}');
  });
});
