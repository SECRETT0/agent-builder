import { describe, it, expect } from "vitest";
import { openDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { MAIN_SKILLS, mainSkillStatus, createAgentWithSkills, attachMainSkill } from "@/lib/main-skills";
import { findConnector } from "@/lib/connector-catalog";

const model = { provider: "groq" as const, modelId: "openai/gpt-oss-120b", temperature: 0.3 };
const folders = (names: string[]) => names.map((name) => ({ name }));
const byId = (id: string) => MAIN_SKILLS.find((x) => x.id === id)!;

describe("main skills", () => {
  it("only_use_connectors_that_need_no_questions", () => {
    for (const m of MAIN_SKILLS) for (const id of m.connectors) {
      const e = findConnector(id);
      if (!e) continue; // shown as coming soon instead
      expect(e.auth, `${m.id} -> ${id}`).toBe("none");
      expect([...(e.env ?? []), ...(e.headers ?? [])].filter((f) => f.required), `${m.id} -> ${id}`).toEqual([]);
    }
  });

  it("are_coming_soon_until_their_skill_folders_and_connectors_exist", () => {
    expect(mainSkillStatus(byId("website-building"), folders([])).missing).toContain("skill build-website");
  });

  it("make_one_agent_from_several_skills_and_reuse_connections", () => {
    const db = openDb(":memory:");
    const picks = [byId("deep-research"), byId("writing")];
    const all = folders(picks.flatMap((p) => p.skills));
    const a = createAgentWithSkills(db, { name: "Helper", model, picks, folders: all });
    expect(a.agent.name).toBe("Helper");
    expect(a.agent.skills.sort()).toEqual([...new Set(picks.flatMap((p) => p.skills))].sort());
    expect(a.agent.maxSteps).toBe(Math.max(...picks.map((p) => p.maxSteps)));
    expect(a.agent.systemPrompt).toContain(picks[0].instructions);
    expect(a.agent.systemPrompt).toContain(picks[1].instructions);
    const conns = [...new Set(picks.flatMap((p) => p.connectors))];
    expect(repo.listConnections(db).map((c) => c.name).sort()).toEqual(conns.sort());

    const b = createAgentWithSkills(db, { name: "Helper", model, picks: [byId("writing")], folders: all });
    expect(b.agent.name).toBe("Helper 2");
    expect(b.created).toEqual([]);
  });

  it("can_be_added_to_an_existing_agent_with_its_connectors", () => {
    const db = openDb(":memory:");
    const agent = repo.createAgent(db, { name: "A", description: "", systemPrompt: "Be kind.", model, skills: ["proofread"], connectionIds: [] });
    const r = attachMainSkill(db, agent, byId("deep-research"), folders(byId("deep-research").skills));
    expect(r.agent.skills).toEqual(expect.arrayContaining(["proofread", ...byId("deep-research").skills]));
    expect(r.agent.connectionIds).toHaveLength(byId("deep-research").connectors.length);
    expect(r.agent.systemPrompt).toContain("Be kind.");
    expect(r.agent.maxSteps).toBeGreaterThanOrEqual(byId("deep-research").maxSteps);
  });
});

describe("skills sent with the first request", () => {
  it("preloads_one_or_two_main_skills_but_not_microskills_or_many", async () => {
    const { skillsToPreload } = await import("@/lib/main-skills");
    expect(skillsToPreload(["build-website"])).toEqual(["build-website"]);
    expect(skillsToPreload(["build-website", "write-content"])).toEqual(["build-website", "write-content"]); // two main skills
    expect(skillsToPreload(["build-website", "my-own-skill"])).toEqual(["build-website"]); // microskills keep load_skill
    expect(skillsToPreload(["summarize-webpage", "plan-campaign", "write-content", "build-website"])).toEqual([]);
  });
});
