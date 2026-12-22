import { describe, it, expect } from "vitest";
import path from "node:path";
import { folderGrants, pathsIn } from "@/lib/cli/folder-grant";

const sandbox = path.resolve("/tmp/sb");
const before = new Set([path.join(sandbox, "old", "index.html"), path.join(sandbox, "site", "about.html")]);
const make = () => folderGrants({ sandbox, prefixes: ["site_check", "files"], existedBefore: (a) => before.has(a) });

describe("allowing one folder for the chat", () => {
  it("covers_later_writes_in_that_folder_for_sandbox_tools", () => {
    const g = make();
    const save = { page: "site/index.html", files: [{ path: "site/index.html", content: "x" }] };
    expect(g.offer("site_check__save_site", save)).toBe("site");
    expect(g.allowed("site_check__save_site", save)).toBeNull();
    g.grant("site_check__save_site", save);
    expect(g.allowed("site_check__save_site", save)).toBe("site");
    expect(g.allowed("site_check__save_site", { site: { files: [{ path: "site/styles.css", content: "" }] } })).toBe("site");
  });
  it("still_asks_for_other_folders_other_connections_and_files_that_existed", () => {
    const g = make();
    g.grant("files__write_file", { path: "site/index.html" });
    expect(g.allowed("files__write_file", { path: "other/a.txt" })).toBeNull();
    expect(g.allowed("site_check__save_site", { files: [{ path: "site/x.html" }] })).toBeNull(); // granted to files only
    expect(g.allowed("files__edit_file", { path: "site/about.html" })).toBeNull(); // was there before the chat
    expect(g.allowed("github__create_file", { path: "site/a" })).toBeNull();
  });
  it("never_offers_paths_outside_the_sandbox_or_spanning_folders", () => {
    const g = make();
    expect(g.offer("files__write_file", { path: "../escape/a.txt" })).toBeNull();
    expect(g.offer("files__write_file", { path: "/etc/passwd" })).toBeNull();
    expect(g.offer("files__move_file", { source: "a/x", destination: "b/x" })).toBeNull();
    expect(g.offer("files__write_file", { path: "notes.txt" })).toBeNull();
    expect(pathsIn({ content: "x" })).toBeNull();
  });
});
