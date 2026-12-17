"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { testConnection, dropPooledClient } from "@/lib/mcp";
import { defaultSkillsDir, deleteSkill, saveSkill } from "@/lib/skills";
import type { McpToolInfo } from "@/lib/types";
import { trustTools } from "@/lib/trust";
import { runProbes } from "@/lib/probe";
import { getModel } from "@/lib/models";
import { envFilePath, extractSecrets, upsertEnvFile } from "@/lib/secrets";
import { saveConversationAsTest, replayTestCase } from "@/lib/replay-service";
import { assertOfflineAllowed, isOffline } from "@/lib/offline-service";
import { offlineViolations } from "@/lib/offline";
import { exportAgent, importPlugin, type ImportReport } from "@/lib/plugin-service";

const AgentSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  description: z.string().max(500),
  systemPrompt: z.string().max(20_000),
  model: z.object({
    provider: z.enum(["anthropic", "openai", "ollama"]),
    modelId: z.string().trim().min(1, "Model id is required"),
    temperature: z.number().min(0).max(2),
  }),
  skills: z.array(z.string()),
  connectionIds: z.array(z.string()),
  toolSettings: z.record(z.string(), z.object({ enabled: z.boolean(), requireApproval: z.boolean() })),
  maxSteps: z.number().int().min(1).max(100),
});

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Invalid input";

export async function saveAgentAction(id: string | null, input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = AgentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const db = getDb();
  const agent = id ? repo.updateAgent(db, id, parsed.data) : repo.createAgent(db, parsed.data);
  revalidatePath("/agents");
  return { ok: true, data: { id: agent.id } };
}

export async function deleteAgentAction(id: string) {
  repo.deleteAgent(getDb(), id);
  revalidatePath("/agents");
  redirect("/agents");
}

export async function newConversationAction(agentId: string) {
  repo.createConversation(getDb(), agentId);
  revalidatePath(`/agents/${agentId}/chat`);
}

// ---------- skills ----------
export async function createSkillAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  try {
    const s = saveSkill(defaultSkillsDir(), {
      name: String(form.get("name") ?? "").trim(),
      description: String(form.get("description") ?? ""),
      instructions: String(form.get("instructions") ?? ""),
    });
    revalidatePath("/skills");
    redirect(`/skills/${s.name}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    return { ok: false, error: (e as Error).message };
  }
}

export async function updateSkillAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  try {
    saveSkill(defaultSkillsDir(), { folder: String(form.get("folder")), raw: String(form.get("raw") ?? "") });
    revalidatePath("/skills");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function deleteSkillAction(name: string) {
  deleteSkill(defaultSkillsDir(), name);
  revalidatePath("/skills");
  redirect("/skills");
}

// ---------- connections ----------
const ConnectionSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(60),
    transport: z.enum(["stdio", "http"]),
    command: z.string().trim(),
    args: z.array(z.string()),
    env: z.record(z.string(), z.string()),
    url: z.string().trim(),
    headers: z.record(z.string(), z.string()),
    sandbox: z
      .object({ enabled: z.boolean(), network: z.boolean(), writablePaths: z.array(z.string()) })
      .default({ enabled: false, network: false, writablePaths: [] }),
  })
  .refine((c) => (c.transport === "stdio" ? c.command.length > 0 : c.url.length > 0), {
    message: "stdio needs a command; HTTP needs a URL",
  });

export async function saveConnectionAction(
  id: string | null,
  input: unknown,
): Promise<ActionResult<{ id: string; movedSecrets: string[] }>> {
  const parsed = ConnectionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  // Never store literal credentials: move them to .env.local and keep ${VAR} references.
  const env = extractSecrets(parsed.data.name, "env", parsed.data.env);
  const headers = extractSecrets(parsed.data.name, "header", parsed.data.headers);
  const moved = [...env.moved, ...headers.moved];
  if (moved.length) upsertEnvFile(envFilePath(), Object.fromEntries(moved.map((m) => [m.name, m.value])));
  const data = { ...parsed.data, env: env.values, headers: headers.values };
  const db = getDb();
  const c = id ? repo.updateConnection(db, id, data) : repo.createConnection(db, data);
  if (id) await dropPooledClient(id); // config changed; reconnect on next chat
  revalidatePath("/connections");
  return { ok: true, data: { id: c.id, movedSecrets: moved.map((m) => m.name) } };
}

export async function testConnectionAction(id: string): Promise<ActionResult<{ tools: McpToolInfo[] }>> {
  const db = getDb();
  const conn = repo.getConnection(db, id);
  if (!conn) return { ok: false, error: "Connection not found" };
  if (isOffline(db)) {
    const v = offlineViolations({ provider: "ollama", ollamaUrl: "http://localhost", connections: [conn] });
    if (v.length) return { ok: false, error: `Offline mode is on. ${v.join(" ")}` };
  }
  try {
    const tools = await testConnection(conn);
    repo.recordConnectionTest(db, id, { tools });
    trustTools(db, id, tools); // pins on first use; later changes wait for review
    revalidatePath("/connections");
    return { ok: true, data: { tools } };
  } catch (e) {
    const error = (e as Error).message || String(e);
    repo.recordConnectionTest(db, id, { error });
    revalidatePath("/connections");
    return { ok: false, error };
  }
}

export async function deleteConnectionAction(id: string) {
  await dropPooledClient(id);
  repo.deleteConnection(getDb(), id);
  revalidatePath("/connections");
}

function isRedirect(e: unknown) {
  return typeof e === "object" && e !== null && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");
}

/** Accept the tool definitions the user just reviewed (the cached list shown on the page). */
export async function acceptToolDefinitionsAction(id: string) {
  const db = getDb();
  const conn = repo.getConnection(db, id);
  if (!conn) return;
  repo.setToolPins(db, id, conn.tools);
  revalidatePath("/connections");
}

export async function runProbeAction(provider: string, modelId: string): Promise<ActionResult<{ passed: number; total: number }>> {
  const parsed = z.object({ provider: z.enum(["anthropic", "openai", "ollama"]), modelId: z.string().min(1) }).safeParse({ provider, modelId });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    assertOfflineAllowed(getDb(), { provider: parsed.data.provider });
    const results = await runProbes(getModel({ provider: parsed.data.provider, modelId, temperature: 0 }));
    repo.saveProbe(getDb(), provider, modelId, results);
    revalidatePath("/models");
    return { ok: true, data: { passed: results.filter((r) => r.pass).length, total: results.length } };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

// ---------- tests and replay ----------
export async function saveTestCaseAction(conversationId: string, _prev: unknown): Promise<ActionResult<{ id: string }>> {
  let id: string;
  try {
    id = saveConversationAsTest(getDb(), conversationId).id;
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  revalidatePath("/tests");
  redirect(`/tests/${id}`);
}

export async function replayTestCaseAction(testCaseId: string, modelKey: string): Promise<ActionResult> {
  try {
    await replayTestCase(getDb(), testCaseId, modelKey);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  revalidatePath(`/tests/${testCaseId}`);
  return { ok: true };
}

export async function deleteTestCaseAction(id: string) {
  repo.deleteTestCase(getDb(), id);
  revalidatePath("/tests");
  redirect("/tests");
}

const PriceSchema = z.object({
  provider: z.enum(["anthropic", "openai", "ollama"]),
  modelId: z.string().min(1),
  input: z.string().trim(),
  output: z.string().trim(),
});

export async function setPriceAction(provider: string, modelId: string, form: FormData): Promise<void> {
  const p = PriceSchema.safeParse({ provider, modelId, input: form.get("input") ?? "", output: form.get("output") ?? "" });
  if (!p.success) return;
  const db = getDb();
  if (p.data.input === "" && p.data.output === "") repo.setPrice(db, provider, modelId, null);
  else {
    const i = Number(p.data.input || 0), o = Number(p.data.output || 0);
    if (Number.isFinite(i) && Number.isFinite(o) && i >= 0 && o >= 0) repo.setPrice(db, provider, modelId, { inputPerMTok: i, outputPerMTok: o });
  }
  revalidatePath("/models");
  revalidatePath("/tests", "layout");
}

// ---------- privacy ----------
export async function setOfflineAction(on: boolean) {
  repo.setSetting(getDb(), "offline", on ? "1" : "0");
  revalidatePath("/", "layout");
}

export async function clearEgressAction() {
  repo.clearEgress(getDb());
  revalidatePath("/privacy");
}

// ---------- plugins ----------
export async function exportAgentAction(agentId: string): Promise<ActionResult<{ dir: string; warnings: string[] }>> {
  try {
    return { ok: true, data: exportAgent(getDb(), agentId) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function importPluginAction(_prev: unknown, form: FormData): Promise<ActionResult<ImportReport>> {
  const dir = String(form.get("dir") ?? "").trim();
  if (!dir) return { ok: false, error: "Enter the path of a plugin folder (the one that contains plugin.json)." };
  try {
    const report = importPlugin(getDb(), dir.replace(/^~(?=$|\/)/, process.env.HOME ?? "~"));
    revalidatePath("/agents");
    revalidatePath("/skills");
    revalidatePath("/connections");
    return { ok: true, data: report };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
