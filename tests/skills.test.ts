import { describe, it, expect } from "vitest";
import { parseSkillMd } from "@/lib/skills";

const valid = `---
name: summarize-webpage
description: Summarize a web page the user gives you.
---
# Summarize

Step one.
`;

describe("parseSkillMd", () => {
  it("parses_name_description_and_instructions", () => {
    expect(parseSkillMd(valid)).toEqual({
      name: "summarize-webpage",
      description: "Summarize a web page the user gives you.",
      instructions: "# Summarize\n\nStep one.",
    });
  });
});

describe("parseSkillMd validation", () => {
  it("rejects_a_file_without_frontmatter", () => {
    expect(() => parseSkillMd("# just markdown")).toThrow(/frontmatter/i);
  });
  it("rejects_missing_description", () => {
    expect(() => parseSkillMd("---\nname: a\n---\nbody")).toThrow(/description/);
  });
  it("rejects_names_that_are_not_lowercase_kebab_case", () => {
    expect(() => parseSkillMd("---\nname: ../evil\ndescription: x\n---\n")).toThrow(/name/);
    expect(() => parseSkillMd("---\nname: Has Spaces\ndescription: x\n---\n")).toThrow(/name/);
  });
  it("rejects_invalid_yaml_with_a_readable_message", () => {
    expect(() => parseSkillMd("---\nname: [unclosed\n---\n")).toThrow(/YAML/);
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach } from "vitest";
import { listSkills, readSkillFile, saveSkill, getSkill } from "@/lib/skills";

let dir: string;
const put = (rel: string, content: string) => {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
};

describe("skills on disk", () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "skills-"));
  });

  it("lists_valid_skills_with_their_extra_files_and_reports_broken_ones", () => {
    put("summarize-webpage/SKILL.md", valid);
    put("summarize-webpage/templates/brief.md", "x");
    put("broken/SKILL.md", "no frontmatter");
    put("wrong-folder/SKILL.md", valid); // name says summarize-webpage
    put("not-a-skill/readme.txt", "ignored");

    const { skills, invalid } = listSkills(dir);
    expect(skills.map((s) => [s.name, s.files])).toEqual([["summarize-webpage", ["templates/brief.md"]]]);
    expect(invalid.map((i) => i.folder).sort()).toEqual(["broken", "wrong-folder"]);
    expect(invalid.find((i) => i.folder === "wrong-folder")!.error).toMatch(/folder/);
  });

  it("returns_an_empty_list_when_the_directory_does_not_exist", () => {
    expect(listSkills(path.join(dir, "nope"))).toEqual({ skills: [], invalid: [] });
  });

  it("reads_an_extra_file_but_refuses_paths_outside_the_skill_folder", () => {
    put("summarize-webpage/SKILL.md", valid);
    put("summarize-webpage/templates/brief.md", "brief template");
    put("secret.txt", "nope");
    expect(readSkillFile(dir, "summarize-webpage", "templates/brief.md")).toBe("brief template");
    expect(() => readSkillFile(dir, "summarize-webpage", "../secret.txt")).toThrow(/outside/);
    expect(() => readSkillFile(dir, "../", "secret.txt")).toThrow(/name/);
  });

  it("saves_a_new_skill_and_reloads_it", () => {
    saveSkill(dir, { name: "triage-bug", description: "Triage a bug report", instructions: "1. Reproduce" });
    expect(getSkill(dir, "triage-bug")).toMatchObject({ description: "Triage a bug report", instructions: "1. Reproduce" });
  });

  it("refuses_to_save_raw_markdown_whose_name_differs_from_the_folder", () => {
    put("summarize-webpage/SKILL.md", valid);
    expect(() => saveSkill(dir, { folder: "summarize-webpage", raw: valid.replace("summarize-webpage", "other") })).toThrow(/folder/);
  });
});

describe("skill versions", () => {
  it("changes_when_the_skill_file_changes", async () => {
    const fs = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
    const { saveSkill, skillVersions } = await import("@/lib/skills");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sv-"));
    saveSkill(dir, { name: "a", description: "d", instructions: "one" });
    const v1 = skillVersions(dir, ["a", "gone"]);
    saveSkill(dir, { name: "a", description: "d", instructions: "two" });
    expect(v1.gone).toBe("missing");
    expect(skillVersions(dir, ["a"]).a).not.toBe(v1.a);
  });
});

describe("bundled skills", () => {
  it("rejects_a_description_over_1024_characters", async () => {
    const { parseSkillMd } = await import("@/lib/skills");
    expect(() => parseSkillMd(`---\nname: a\ndescription: ${"x".repeat(1025)}\n---\nbody`)).toThrow(/1024/);
  });

  it("are_all_valid_and_every_file_they_mention_exists", async () => {
    const fs = await import("node:fs"); const path = await import("node:path");
    const { listSkills } = await import("@/lib/skills");
    const dir = path.join(process.cwd(), "skills");
    const { skills, invalid } = listSkills(dir) as { skills: { name: string; instructions: string }[]; invalid: unknown[] };
    expect(invalid).toEqual([]);
    expect(skills.length).toBeGreaterThanOrEqual(8);
    for (const s of skills) {
      for (const [, rel] of s.instructions.matchAll(/`((?:templates|references)\/[^`]+)`/g)) {
        expect(fs.existsSync(path.join(dir, s.name, rel)), `${s.name}: ${rel}`).toBe(true);
      }
    }
  });
});
