import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sandboxCommand } from "@/lib/sandbox";

const ctx = { cwd: "/proj", home: "/home/me", execDir: "/usr/bin" };

describe("sandboxCommand on Linux", () => {
  it("wraps_the_server_in_bwrap_with_no_network_a_hidden_home_and_only_listed_paths_writable", () => {
    const { command, args } = sandboxCommand("linux", "node", ["server.js", "./sandbox"], { enabled: true, network: false, writablePaths: ["./sandbox"] }, ctx);
    expect(command).toBe("bwrap");
    const s = args.join(" ");
    expect(s).toContain("--unshare-all");
    expect(s).not.toContain("--share-net");
    expect(s).toContain("--tmpfs /home/me");
    expect(s).toContain("--ro-bind /proj /proj");
    expect(s).toContain("--bind /proj/sandbox /proj/sandbox");
    expect(args.slice(args.indexOf("--") + 1)).toEqual(["node", "server.js", "./sandbox"]);
  });
  it("hides_the_apps_env_file_and_database_folder_from_the_server", () => {
    const s = sandboxCommand("linux", "node", [], { enabled: true, network: false, writablePaths: [] },
      { ...ctx, hideFiles: ["/proj/.env.local"], hideDirs: ["/proj/data"] }).args.join(" ");
    expect(s).toContain("--ro-bind /dev/null /proj/.env.local");
    expect(s).toContain("--tmpfs /proj/data");
  });
  it("keeps_the_network_when_asked", () => {
    expect(sandboxCommand("linux", "x", [], { enabled: true, network: true, writablePaths: [] }, ctx).args).toContain("--share-net");
  });
});

describe("sandboxCommand on macOS", () => {
  it("uses_sandbox_exec_with_a_profile_that_denies_network_and_writes_outside_listed_paths", () => {
    const { command, args } = sandboxCommand("darwin", "node", ["s.js"], { enabled: true, network: false, writablePaths: ["out"] }, ctx);
    expect(command).toBe("sandbox-exec");
    const profile = args[args.indexOf("-p") + 1];
    expect(profile).toContain("(deny network*)");
    expect(profile).toContain('(allow file-write* (subpath "/proj/out"))');
    expect(profile).toContain('(deny file-read* (subpath "/home/me"))');
    expect(args.slice(-2)).toEqual(["node", "s.js"]);
  });
});

it("refuses_on_windows_with_a_clear_message", () => {
  expect(() => sandboxCommand("win32", "x", [], { enabled: true, network: false, writablePaths: [] }, ctx)).toThrow(/Windows/);
});

const hasBwrap = process.platform === "linux" && spawnSync("bwrap", ["--version"]).status === 0;
describe.runIf(hasBwrap)("bwrap for real", () => {
  it("blocks_reading_home_files_writing_outside_listed_paths_and_the_network", () => {
    const home = os.homedir();
    const secret = path.join(home, `ab-secret-${process.pid}.txt`);
    fs.writeFileSync(secret, "top secret");
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "proj-"));
    fs.mkdirSync(path.join(project, "out"));
    fs.writeFileSync(path.join(project, ".env.local"), "ANTHROPIC_API_KEY=sk-test");
    const script = `
      const fs=require("fs");
      const r={};
      try{fs.readFileSync(${JSON.stringify(secret)});r.readHome="yes"}catch{r.readHome="no"}
      try{r.readEnv=fs.readFileSync(${JSON.stringify(path.join(project, ".env.local"))},"utf8").includes("sk-test")?"leaked":"hidden"}catch{r.readEnv="hidden"}
      try{fs.writeFileSync(${JSON.stringify(path.join(project, "x.txt"))},"x");r.writeProject="yes"}catch{r.writeProject="no"}
      try{fs.writeFileSync(${JSON.stringify(path.join(project, "out", "ok.txt"))},"x");r.writeOut="yes"}catch{r.writeOut="no"}
      require("net").connect(53,"1.1.1.1").on("connect",()=>{r.net="yes";done()}).on("error",()=>{r.net="no";done()});
      function done(){console.log(JSON.stringify(r));process.exit(0)}`;
    const { command, args } = sandboxCommand("linux", process.execPath, ["-e", script], { enabled: true, network: false, writablePaths: ["out"] },
      { cwd: project, home, execDir: path.dirname(process.execPath), hideFiles: [path.join(project, ".env.local")] });
    const out = spawnSync(command, args, { encoding: "utf8", timeout: 15000 });
    fs.rmSync(secret);
    expect(JSON.parse(out.stdout.trim())).toEqual({ readHome: "no", readEnv: "hidden", writeProject: "no", writeOut: "yes", net: "no" });
  });
});
