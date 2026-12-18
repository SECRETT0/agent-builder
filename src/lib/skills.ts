import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml, stringify as toYaml } from "yaml";

export interface ParsedSkill { name: string; description: string; instructions: string }

export class SkillParseError extends Error {}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
export const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function parseSkillMd(source: string): ParsedSkill {
  const m = FRONTMATTER.exec(source);
  if (!m) throw new SkillParseError("SKILL.md must start with YAML frontmatter between --- lines");

  let meta: unknown;
  try {
    meta = parseYaml(m[1]);
  } catch (e) {
    throw new SkillParseError(`Invalid YAML in frontmatter: ${(e as Error).message.split("\n")[0]}`);
  }
  if (!meta || typeof meta !== "object") throw new SkillParseError("Frontmatter must be a YAML mapping");
  const { name, description } = meta as Record<string, unknown>;

  if (typeof name !== "string" || !SKILL_NAME.test(name) || name.length > 64) {
    throw new SkillParseError("Frontmatter `name` is required: lowercase letters, digits and single hyphens, max 64 chars");
  }
  if (typeof description !== "string" || !description.trim()) {
    throw new SkillParseError("Frontmatter `description` is required");
  }
  if (description.trim().length > 1024) {
    throw new SkillParseError("Frontmatter `description` must be 1024 characters or fewer (Agent Skills spec)");
  }
  return { name, description: description.trim(), instructions: m[2].trim() };
}

export interface Skill extends ParsedSkill {
  /** Extra files in the skill folder, relative to it, excluding SKILL.md. */
  files: string[];
}

export interface InvalidSkill { folder: string; error: string }

export const defaultSkillsDir = () => path.join(process.cwd(), "skills");

function assertName(name: string) {
  if (!SKILL_NAME.test(name)) throw new SkillParseError(`Invalid skill name "${name}"`);
}

function listFiles(root: string, rel = ""): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(root, r));
    else if (r !== "SKILL.md") out.push(r);
  }
  return out.sort();
}

function loadFolder(dir: string, folder: string): Skill {
  const parsed = parseSkillMd(fs.readFileSync(path.join(dir, folder, "SKILL.md"), "utf8"));
  if (parsed.name !== folder) {
    throw new SkillParseError(`Frontmatter name "${parsed.name}" must match its folder "${folder}"`);
  }
  return { ...parsed, files: listFiles(path.join(dir, folder)) };
}

export function listSkills(dir: string): { skills: Skill[]; invalid: InvalidSkill[] } {
  const skills: Skill[] = [];
  const invalid: InvalidSkill[] = [];
  if (!fs.existsSync(dir)) return { skills, invalid };
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !fs.existsSync(path.join(dir, entry.name, "SKILL.md"))) continue;
    try {
      skills.push(loadFolder(dir, entry.name));
    } catch (e) {
      invalid.push({ folder: entry.name, error: (e as Error).message });
    }
  }
  skills.sort((a, b) => a.name.localeCompare(b.name));
  return { skills, invalid };
}

export function getSkill(dir: string, name: string): Skill | null {
  assertName(name);
  if (!fs.existsSync(path.join(dir, name, "SKILL.md"))) return null;
  return loadFolder(dir, name);
}

export function readSkillMdRaw(dir: string, name: string): string | null {
  assertName(name);
  const p = path.join(dir, name, "SKILL.md");
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
}

/** Read an extra file from a skill folder. Refuses anything that resolves outside the folder. */
export function readSkillFile(dir: string, name: string, relPath: string): string {
  assertName(name);
  const root = path.resolve(dir, name);
  const target = path.resolve(root, relPath);
  if (!target.startsWith(root + path.sep)) throw new SkillParseError(`Path "${relPath}" is outside the skill folder`);
  return fs.readFileSync(target, "utf8");
}

export function serializeSkill(s: ParsedSkill): string {
  return `---\n${toYaml({ name: s.name, description: s.description }).trimEnd()}\n---\n\n${s.instructions.trim()}\n`;
}

/**
 * Save a skill, either from fields (creates the folder) or as raw SKILL.md text for an existing folder.
 * Raw text is validated before anything is written.
 */
export function saveSkill(dir: string, input: ParsedSkill | { folder: string; raw: string }): Skill {
  let folder: string;
  let content: string;
  if ("raw" in input) {
    assertName(input.folder);
    const parsed = parseSkillMd(input.raw);
    if (parsed.name !== input.folder) {
      throw new SkillParseError(`Frontmatter name "${parsed.name}" must match its folder "${input.folder}"`);
    }
    folder = input.folder;
    content = input.raw;
  } else {
    content = serializeSkill(input);
    folder = parseSkillMd(content).name; // validates fields the same way as files on disk
  }
  fs.mkdirSync(path.join(dir, folder), { recursive: true });
  fs.writeFileSync(path.join(dir, folder, "SKILL.md"), content);
  return loadFolder(dir, folder);
}

export function deleteSkill(dir: string, name: string) {
  assertName(name);
  fs.rmSync(path.join(dir, name), { recursive: true, force: true });
}

/** A short content hash of each skill's SKILL.md, so a replay can say which version it ran. */
export function skillVersions(dir: string, names: string[]): Record<string, string> {
  return Object.fromEntries(
    names.map((n) => {
      const raw = readSkillMdRaw(dir, n);
      return [n, raw === null ? "missing" : createHash("sha256").update(raw).digest("hex").slice(0, 12)];
    }),
  );
}
