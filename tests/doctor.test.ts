import { describe, it, expect } from "vitest";
import { openDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { runDoctor, type DoctorDeps } from "@/lib/doctor";

const deps = (over: Partial<DoctorDeps> = {}): DoctorDeps => ({
  nodeVersion: "24.1.0", platform: "linux", home: "/tmp/x", writable: () => true,
  env: {}, skills: [{ name: "proofread" }], invalidSkills: [],
  checkKey: async () => ({ ok: true }), ollamaModels: async () => ({ models: [], error: "fetch failed" }),
  onPath: () => true, signedIn: () => true, approvalLogOk: () => true, ...over,
});

describe("doctor", () => {
  it("says_what_to_do_when_no_model_is_set_up", async () => {
    const db = openDb(":memory:");
    const r = await runDoctor(db, deps());
    const m = r.find((x) => x.area === "Models")!;
    expect(m.status).toBe("fail");
    expect(m.fix).toMatch(/agent-builder setup/);
  });

  it("flags_an_old_node_a_refused_key_and_an_agent_whose_parts_are_missing", async () => {
    const db = openDb(":memory:");
    repo.createAgent(db, { name: "A", description: "", systemPrompt: "x", model: { provider: "openai", modelId: "m", temperature: 0 }, skills: ["proofread", "gone"], connectionIds: [] });
    const r = await runDoctor(db, deps({
      nodeVersion: "20.19.0", env: { OPENAI_API_KEY: "bad" },
      checkKey: async () => ({ ok: false, refused: true, message: "OpenAI refused this key (HTTP 401)." }),
    }));
    const by = (s: string) => r.filter((x) => x.title.includes(s) || x.area.includes(s));
    expect(by("Node")[0].status).toBe("fail");
    expect(by("OpenAI")[0]).toMatchObject({ status: "fail" });
    expect(by("OpenAI")[0].fix).toMatch(/setup/);
    expect(r.find((x) => x.area === "Agents" && x.title.includes("A"))).toMatchObject({ status: "fail" });
    expect(JSON.stringify(r)).toContain("gone");
  });

  it("flags_a_local_server_whose_program_is_missing_and_a_missing_sign_in", async () => {
    const db = openDb(":memory:");
    repo.createConnection(db, { name: "tool", transport: "stdio", command: "uvx", args: [], env: {}, url: "", headers: {} });
    repo.createConnection(db, { name: "notion", transport: "http", command: "", args: [], env: {}, url: "https://mcp.notion.com/mcp", headers: {}, oauth: {} });
    const r = await runDoctor(db, deps({ env: { GROQ_API_KEY: "k" }, onPath: (c) => c !== "uvx", signedIn: () => false }));
    expect(r.find((x) => x.title.includes("tool"))).toMatchObject({ status: "fail" });
    expect(r.find((x) => x.title.includes("tool"))!.fix).toMatch(/uv/);
    expect(r.find((x) => x.title.includes("notion"))!.fix).toMatch(/signin "notion"/);
  });
});

describe("doctor on Node 22", () => {
  it("warns_but_does_not_fail", async () => {
    const { openDb } = await import("@/lib/db");
    const r = await runDoctor(openDb(":memory:"), deps({ nodeVersion: "22.24.0", env: { GROQ_API_KEY: "k" } }));
    expect(r.find((x) => x.title.startsWith("Node"))!.status).toBe("warn");
  });
});
