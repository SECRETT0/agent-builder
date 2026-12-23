import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { changedTextFiles } from "@/lib/cli/changed-files";

describe("files changed in a turn", () => {
  it("lists_text_files_changed_since_a_time_and_skips_old_and_binary_ones", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chg-"));
    fs.writeFileSync(path.join(dir, "old.md"), "old");
    const past = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(dir, "old.md"), past, past);
    const since = Date.now() - 1000;
    fs.mkdirSync(path.join(dir, "site"));
    fs.writeFileSync(path.join(dir, "site", "index.html"), "<h1>x</h1>");
    fs.writeFileSync(path.join(dir, "report.pdf"), "%PDF");
    expect(changedTextFiles(dir, since)).toEqual([{ path: "site/index.html", text: "<h1>x</h1>" }]);
    expect(changedTextFiles(dir, since, { maxBytes: 3 })[0].text).toBe("<h1");
  });
});
