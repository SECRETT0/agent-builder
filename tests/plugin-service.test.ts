import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import { openDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { seed, SEED_AGENT_ID } from "@/lib/seed";
import { exportAgent, importPlugin, EXPORT_DIR } from "@/lib/plugin-service";

afterAll(() => fs.rmSync(EXPORT_DIR, { recursive: true, force: true }));

describe("plugin service", () => {
  it("exports_the_example_agent_and_imports_it_into_a_fresh_install", () => {
    const a = openDb(":memory:");
    seed(a);
    const agent = repo.getAgent(a, SEED_AGENT_ID)!;
    repo.updateAgent(a, agent.id, { ...agent, toolSettings: { "seed-filesystem:write_file": { enabled: false, requireApproval: true } } });
    const { dir } = exportAgent(a, SEED_AGENT_ID);

    const b = openDb(":memory:");
    const report = importPlugin(b, dir);
    expect(report.skills).toEqual(["summarize-webpage"]);
    expect(report.connections).toEqual(["filesystem"]);
    expect(report.notes.join("\n")).toMatch(/already installed/);
    const imported = repo.getAgent(b, report.agentId!)!;
    const conn = repo.listConnections(b)[0];
    expect(imported).toMatchObject({ name: agent.name, systemPrompt: agent.systemPrompt, model: agent.model, skills: ["summarize-webpage"], connectionIds: [conn.id] });
    expect(imported.toolSettings).toEqual({ [`${conn.id}:write_file`]: { enabled: false, requireApproval: true } });
  });
});
