import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chooseHome, prepareHome } from "@/lib/home";

function fakePackage() {
  const pkg = fs.mkdtempSync(path.join(os.tmpdir(), "pkg-"));
  fs.mkdirSync(path.join(pkg, "skills", "proofread"), { recursive: true });
  fs.writeFileSync(path.join(pkg, "skills", "proofread", "SKILL.md"), "v1");
  fs.mkdirSync(path.join(pkg, "sandbox", "examples"), { recursive: true });
  fs.writeFileSync(path.join(pkg, "sandbox", "examples", "a.txt"), "hi");
  return pkg;
}

describe("where your agents and keys live", () => {
  it("keeps_using_the_folder_from_before_the_rename", () => {
    const pkg = fakePackage();
    const user = fs.mkdtempSync(path.join(os.tmpdir(), "user-"));
    expect(chooseHome(pkg, {}, user)).toBe(path.join(user, ".proofhand"));
    fs.mkdirSync(path.join(user, ".agent-builder"));
    expect(chooseHome(pkg, {}, user)).toBe(path.join(user, ".agent-builder"));
  });

  it("uses_PROOFHAND_HOME_or_the_old_variable_then_an_existing_repo_data_folder_then_the_home_folder", () => {
    const pkg = fakePackage();
    expect(chooseHome(pkg, { PROOFHAND_HOME: "/x/p", AGENT_BUILDER_HOME: "/x/y" }, "/home/me")).toBe(path.resolve("/x/p"));
    expect(chooseHome(pkg, { AGENT_BUILDER_HOME: "/x/y" }, "/home/me")).toBe(path.resolve("/x/y"));
    expect(chooseHome(pkg, {}, "/home/me")).toBe(path.join("/home/me", ".proofhand"));
    fs.mkdirSync(path.join(pkg, "data"));
    expect(chooseHome(pkg, {}, "/home/me")).toBe(pkg);
  });

  it("copies_bundled_skills_and_samples_and_updates_only_skills_you_have_not_changed", () => {
    const pkg = fakePackage();
    const home = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "home-")), ".agent-builder");
    prepareHome(pkg, home);
    expect(fs.readFileSync(path.join(home, "skills", "proofread", "SKILL.md"), "utf8")).toBe("v1");
    expect(fs.readFileSync(path.join(home, "sandbox", "examples", "a.txt"), "utf8")).toBe("hi");

    fs.writeFileSync(path.join(pkg, "skills", "proofread", "SKILL.md"), "v2");
    fs.mkdirSync(path.join(pkg, "skills", "todo-list"));
    fs.writeFileSync(path.join(pkg, "skills", "todo-list", "SKILL.md"), "t1");
    prepareHome(pkg, home);
    expect(fs.readFileSync(path.join(home, "skills", "proofread", "SKILL.md"), "utf8")).toBe("v2");
    expect(fs.existsSync(path.join(home, "skills", "todo-list", "SKILL.md"))).toBe(true);

    fs.writeFileSync(path.join(home, "skills", "proofread", "SKILL.md"), "mine");
    fs.writeFileSync(path.join(pkg, "skills", "proofread", "SKILL.md"), "v3");
    fs.rmSync(path.join(home, "sandbox", "examples", "a.txt"));
    prepareHome(pkg, home);
    expect(fs.readFileSync(path.join(home, "skills", "proofread", "SKILL.md"), "utf8")).toBe("mine");
    expect(fs.existsSync(path.join(home, "sandbox", "examples", "a.txt"))).toBe(false);
  });

  it("does_nothing_when_home_is_the_package_itself", () => {
    const pkg = fakePackage();
    prepareHome(pkg, pkg);
    expect(fs.existsSync(path.join(pkg, "skills", ".bundled.json"))).toBe(false);
  });
});
