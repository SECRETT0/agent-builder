import { describe, it, expect } from "vitest";
import { openDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { AGENT_TEMPLATES, templateStatus, createFromTemplate } from "@/lib/agent-templates";
import { findConnector } from "@/lib/connector-catalog";

const model = { provider: "groq" as const, modelId: "openai/gpt-oss-120b", temperature: 0.3 };
const have = (names: string[]) => names.map((name) => ({ name }));

describe("ready-made agents", () => {
  it("every_template_names_connectors_that_need_no_questions", () => {
    for (const t of AGENT_TEMPLATES) for (const id of t.connectors) {
      const e = findConnector(id);
      if (!e) continue; // reported as unavailable instead
      expect(e.auth, `${t.id} -> ${id}`).toBe("none");
      expect([...(e.env ?? []), ...(e.headers ?? [])].filter((f) => f.required), `${t.id} -> ${id}`).toEqual([]);
    }
  });

  it("is_unavailable_until_its_skills_and_connectors_exist", () => {
    const t = AGENT_TEMPLATES.find((x) => x.id === "website-builder")!;
    expect(templateStatus(t, have([])).missing).toContain("skill build-website");
  });

  it("creates_the_agent_and_reuses_a_connection_it_already_made", () => {
    const db = openDb(":memory:");
    const t = AGENT_TEMPLATES.find((x) => x.id === "researcher")!;
    const skills = have(t.skills);
    const a = createFromTemplate(db, t, model, skills);
    expect(a.agent).toMatchObject({ name: "Researcher", skills: t.skills, model, maxSteps: t.maxSteps });
    expect(a.created.map((c) => c.name).sort()).toEqual([...t.connectors].sort());
    const b = createFromTemplate(db, t, model, skills);
    expect(b.agent.name).toBe("Researcher 2");
    expect(b.created).toEqual([]);
    expect(b.agent.connectionIds.sort()).toEqual(a.agent.connectionIds.sort());
    expect(repo.listConnections(db)).toHaveLength(t.connectors.length);
  });
});
