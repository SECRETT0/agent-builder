/**
 * Proofhand: build and run agents from the terminal. Plain commands, no menus.
 *
 *   proofhand new              create an agent (a few short questions)
 *   proofhand                  chat with your agent (setup on first run)
 *   proofhand chat <agent>     chat with it; tools that change things ask first
 *   proofhand help             every command
 *
 * Without `npm link`, use `npm run cli -- <command>` from this folder.
 */
import "./bootstrap";
import readline from "node:readline/promises";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { stdin, stdout } from "node:process";
import type { ModelMessage } from "ai";

const { getDb } = await import("../src/lib/db");
const repo = await import("../src/lib/repo");
const { providerStatus, listOllamaModels, listCompatibleModels, getModel } = await import("../src/lib/models");
const { PROVIDER_IDS } = await import("../src/lib/providers");
const { defaultSkillsDir, listSkills } = await import("../src/lib/skills");
const { createAgentWizard, connectWizard, parseArgs, applyAgentEdits, setToolPermission, EDIT_FLAGS } = await import("../src/lib/cli/wizard");
const { chatTurn, style } = await import("../src/lib/cli/chat-session");
const { assembleAgentTools } = await import("../src/lib/agent-tools");
const { assertOfflineAllowed, isOffline, agentOfflineViolations } = await import("../src/lib/offline-service");
const { installEgressGuard } = await import("../src/lib/egress-install");
const { getApprovalSecret } = await import("../src/lib/approval-secret");
const { appendApproval, verifyApprovalLog, listApprovals } = await import("../src/lib/approval-log");
const { testConnection, closeAllPooledClients, findModuleDir } = await import("../src/lib/mcp");
const { trustTools } = await import("../src/lib/trust");
const { comparePins } = await import("../src/lib/tool-pins");
const { effectiveSetting } = await import("../src/lib/tool-policy");
const { envFilePath, upsertEnvFile } = await import("../src/lib/secrets");
const { runProbes } = await import("../src/lib/probe");
const { saveHistoryAsTest, replayTestCase } = await import("../src/lib/replay-service");
const { diffToolCalls, costOf } = await import("../src/lib/replay");
const { exportAgent, importPlugin } = await import("../src/lib/plugin-service");
const { zipFolder } = await import("../src/lib/zip");
const { DEFAULT_SANDBOX } = await import("../src/lib/sandbox");
const { findConnector } = await import("../src/lib/connector-catalog");
const { catalogWizard, saveCatalogConnection, searchCatalog, catalogNeeds } = await import("../src/lib/cli/wizard");
const { authorizeConnection, SignInRequiredError } = await import("../src/lib/oauth");
const { browserCommand } = await import("../src/lib/cli/open-url");
const { setupWizard, checkKey } = await import("../src/lib/cli/setup");
const { skillsToPreload } = await import("../src/lib/main-skills");
const { folderGrants, pathsIn } = await import("../src/lib/cli/folder-grant");
const { changedTextFiles } = await import("../src/lib/cli/changed-files");
const { reviewWork, reviewMessage } = await import("../src/lib/review");
/** The self-check: the rules in src/lib/review.ts, in the shape chatTurn passes. */
const reviewFn: import("../src/lib/cli/chat-session").ReviewFn = (w) =>
  reviewWork({
    request: w.request.join("\n\n"), files: w.files, reply: w.reply, today: w.today,
    calls: w.calls.map((c) => ({ name: c.name, input: c.input, output: c.output ?? c.error ?? "", error: c.error !== null ? true : undefined })),
  }).map((p) => ({ kind: p.kind, message: p.text }));
const reviewNote = (problems: { kind?: string; message: string }[]) =>
  reviewMessage(problems.map((p) => ({ kind: (p.kind ?? "overclaim") as Parameters<typeof reviewMessage>[0][number]["kind"], text: p.message })));
const { exposedToolName } = await import("../src/lib/mcp-tools");
const { lighterModels } = await import("../src/lib/providers");
const { MAIN_SKILLS, UPCOMING_MAIN_SKILL_FOLDERS, findMainSkill, mainSkillStatus, createAgentWithSkills, attachMainSkill } = await import("../src/lib/main-skills");
const { runDoctor } = await import("../src/lib/doctor");
const { SEED_AGENT_ID } = await import("../src/lib/seed");
const { isSignedIn } = await import("../src/lib/oauth");

// The SDK's own warnings go to the console mid-answer; they're for developers, not for chat.
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;
installEgressGuard();
const db = getDb();
try { repo.closeStaleRuns(db); } catch { /* a read-only folder shouldn't stop the app */ }
const ROOT = process.cwd(); // your home folder (see scripts/bootstrap.ts)
const PKG = process.env.AGENT_BUILDER_PACKAGE!;
const BIN = "proofhand";

// Readline is opened only when a command needs to ask something, so `serve` can hand stdin
// to the MCP server untouched. Piped lines (scripts, tests) are queued so none are lost.
// In a terminal, nothing typed while the agent is answering is echoed or sent: it is held,
// and put back on the next prompt to edit or send with Enter.
let rl = null as readline.Interface | null;
class EndOfInput extends Error {}
const queued: string[] = [];
let held: string[] = [];
let waiter: ((line: string | null) => void) | null = null;
let inputEnded = false;
let muted = false;
const TTY = Boolean(stdin.isTTY && stdout.isTTY);
// readline writes its echo through this; while an answer is streaming the echo is dropped.
const rlOut = new Proxy(stdout, {
  get(t, p) {
    if (p === "write") return (chunk: unknown, ...rest: unknown[]) => (muted ? true : (t.write as (...a: unknown[]) => boolean)(chunk, ...rest));
    const v = Reflect.get(t, p);
    return typeof v === "function" ? v.bind(t) : v;
  },
});

function openInput() {
  if (rl) return rl;
  rl = readline.createInterface({ input: stdin, output: TTY ? rlOut : stdout, terminal: TTY });
  rl.on("line", (line) => {
    if (waiter) { const w = waiter; waiter = null; w(line); return; }
    if (TTY) { if (line.trim()) held.push(line); } else queued.push(line);
  });
  rl.on("close", () => { inputEnded = true; const w = waiter; waiter = null; w?.(null); });
  rl.on("SIGINT", onInterrupt);
  return rl;
}

/** While the agent answers: no echo, and typed lines are held for the next prompt. */
function holdInput(on: boolean) {
  if (!TTY) return;
  if (on) { openInput(); muted = true; return; }
  muted = false;
}

const io = {
  write: (s: string) => { stdout.write(s); },
  live: TTY,
  ask: async (q: string, o: { prefill?: boolean } = {}) => {
    const r = openInput();
    const wasMuted = muted;
    muted = false;
    try { return await askLine(r, q, o.prefill ?? !wasMuted); } finally { muted = wasMuted; }
  },
  confirm: async (q: string) => {
    for (;;) {
      const a = (await io.ask(`${q} [y/N] `, { prefill: false })).trim().toLowerCase();
      if (a === "" || a === "n" || a === "no") return false;
      if (a === "y" || a === "yes") return true;
    }
  },
  askSecret: async (q: string) => {
    if (!TTY) return io.ask(q);
    const r = openInput();
    stdout.write(q);
    r.setPrompt("");
    muted = true; // readline's echo is dropped, so the key never appears on screen or in scrollback
    try {
      const line = inputEnded ? null : await new Promise<string | null>((res) => { waiter = res; });
      if (line === null) throw new EndOfInput();
      stdout.write(`${"•".repeat(Math.min(12, line.trim().length))} ${style.dim(`(${line.trim().length} characters)`)}\n`);
      return line;
    } finally { muted = false; }
  },
  approve: async (q: string, folder: string): Promise<"yes" | "no" | "folder"> => {
    for (;;) {
      const a = (await io.ask(`${q}\n  ${style.dim(`y = yes, n = no, a = yes, and allow changes in ${folder}/ for the rest of this chat`)} [y/N/a] `, { prefill: false })).trim().toLowerCase();
      if (a === "" || a === "n" || a === "no") return "no";
      if (a === "y" || a === "yes") return "yes";
      if (a === "a" || a === "all") return "folder";
    }
  },
};

async function askLine(r: readline.Interface, q: string, prefillHeld: boolean): Promise<string> {
  {
    if (TTY && prefillHeld && held.length) stdout.write(style.dim("\n(What you typed while it was answering is below. Press Enter to send it, or edit it first.)"));
    if (!TTY) {
      stdout.write(q);
      const next = queued.length ? queued.shift()! : inputEnded ? null : await new Promise<string | null>((res) => { waiter = res; });
      if (next === null) throw new EndOfInput();
      stdout.write(`${next}\n`); // echo piped answers so transcripts read naturally
      return next;
    }
    const nl = q.lastIndexOf("\n");
    if (nl >= 0) stdout.write(q.slice(0, nl + 1));
    const partial = r.line;
    if (partial && partial.trim()) held.push(partial);
    if (partial) { muted = true; r.write(null, { ctrl: true, name: "e" }); r.write(null, { ctrl: true, name: "u" }); muted = false; } // clear what readline kept; it's in held now
    const prefill = prefillHeld ? held.join(" ") : "";
    if (prefillHeld) held = [];
    r.setPrompt(q.slice(nl + 1));
    r.prompt();
    if (prefill) r.write(prefill);
    const next = inputEnded ? null : await new Promise<string | null>((res) => { waiter = res; });
    if (next === null) throw new EndOfInput();
    return next;
  }
}

// Runs still open when the program closes are marked as stopped, so `runs` never shows them as running forever.
const openRuns = new Set<{ finish: (p: Parameters<typeof repo.finishRun>[2]) => void }>();
process.on("exit", () => {
  for (const l of [...openRuns]) { try { l.finish({ status: "error", steps: 0, inputTokens: 0, outputTokens: 0, error: "Stopped: Proofhand was closed during this answer." }); } catch { /* closing */ } }
});

// Ctrl+C stops the answer being written; a second Ctrl+C (or one at a prompt) quits.
let turnAbort: AbortController | null = null;
function onInterrupt() {
  if (turnAbort && !turnAbort.signal.aborted) { turnAbort.abort(); return; }
  stdout.write("\n");
  process.exit(130);
}
process.on("SIGINT", onInterrupt);

/** How this copy was started, so the hint matches: a global install or npx. */
function startCommand() {
  return onPath(BIN) && !(PKG ?? "").includes(`${path.sep}_npx${path.sep}`) ? BIN : "npx github:SECRETT0/agent-builder";
}

/** The agent to chat with when none is named: the only one, or a pick, most recently used first. */
async function pickAgent() {
  const all = repo.listAgents(db);
  if (all.length === 0) return newAgent({});
  if (all.length === 1) return all[0];
  const lastUsed = new Map<string, string>();
  for (const r of repo.listRuns(db, 500)) if (!lastUsed.has(r.agentId)) lastUsed.set(r.agentId, r.startedAt);
  const sorted = [...all].sort((a, b) => (lastUsed.get(b.id) ?? "").localeCompare(lastUsed.get(a.id) ?? ""));
  sorted.forEach((a, i) => say(`  ${i + 1}. ${style.bold(a.name)} ${style.dim(`${a.model.provider}:${a.model.modelId}`)}`));
  for (;;) {
    const a = (await io.ask(`Chat with which agent? [1] `)).trim();
    const n = a === "" ? 1 : Number(a);
    if (Number.isInteger(n) && n >= 1 && n <= sorted.length) return sorted[n - 1];
    const byName = sorted.find((x) => x.name.toLowerCase().startsWith(a.toLowerCase()));
    if (byName) return byName;
  }
}

class UserError extends Error {}
const fail = (msg: string): never => { throw new UserError(msg); };
const say = (s = "") => io.write(`${s}\n`);

const localModels = async (p: string) =>
  p === "ollama" ? (await listOllamaModels()).models : p === "openai-compatible" ? (await listCompatibleModels()).models : [];

function findAgent(nameOrId: string | undefined) {
  const all = repo.listAgents(db);
  if (!nameOrId) {
    if (all.length === 1) return all[0];
    return fail(all.length ? `Which agent? ${all.map((a) => `"${a.name}"`).join(", ")}` : `No agents yet. Create one: ${BIN} new`);
  }
  const t = nameOrId.trim().toLowerCase();
  const exact = repo.getAgent(db, nameOrId) ?? all.find((a) => a.name.toLowerCase() === t);
  if (exact) return exact;
  const prefix = all.filter((a) => a.name.toLowerCase().startsWith(t));
  if (prefix.length === 1) return prefix[0];
  return fail(prefix.length ? `"${nameOrId}" matches ${prefix.map((a) => `"${a.name}"`).join(", ")}. Be more specific.` : `No agent called "${nameOrId}". See: ${BIN} agents`);
}

function findConnection(name: string | undefined) {
  if (!name) fail(`Which connection? See: ${BIN} connections`);
  const c = repo.listConnections(db).find((x) => x.name.toLowerCase() === name!.toLowerCase() || x.id === name);
  return c ?? fail(`No connection called "${name}". See: ${BIN} connections`);
}

function findTest(ref: string | undefined) {
  if (!ref) fail(`Which test? See: ${BIN} tests`);
  const all = repo.listTestCases(db);
  const r = ref!.toLowerCase();
  const exact = all.filter((t) => t.id.startsWith(ref!) || t.name.toLowerCase() === r);
  const m = exact.length ? exact : all.filter((t) => t.name.toLowerCase().startsWith(r));
  if (m.length === 1) return m[0];
  return fail(m.length ? `"${ref}" matches ${m.length} tests. Use more of the id.` : `No test "${ref}". See: ${BIN} tests`);
}

function parseModelKey(key: string | undefined) {
  const i = key?.indexOf(":") ?? -1;
  if (!key || i < 1 || !key.slice(i + 1) || !(PROVIDER_IDS as readonly string[]).includes(key.slice(0, i))) {
    fail(`Give a model as provider:model, e.g. ollama:llama3.2. Providers: ${PROVIDER_IDS.join(", ")}`);
  }
  return { provider: key!.slice(0, i) as (typeof PROVIDER_IDS)[number], modelId: key!.slice(i + 1) };
}

const skillList = () => listSkills(defaultSkillsDir()).skills.map(({ name, description }) => ({ name, description }));
const short = (id: string) => id.slice(0, 8);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// ── Agents ────────────────────────────────────────────────────────────────────

/** A model that should work now: a configured cloud provider first, then an installed local model. */
async function defaultModel() {
  const status = providerStatus();
  const cloud = status.find((p) => !p.local && p.configured);
  if (cloud) return { provider: cloud.id, modelId: cloud.models[0], temperature: 0.3 };
  const installed = await localModels("ollama");
  if (installed.length) return { provider: "ollama" as const, modelId: installed[0], temperature: 0.3 };
  return null;
}


/** Main skills that can be picked now, and the names of ones still waiting for their files. */
function mainSkillsNow() {
  const folders = skillList();
  return {
    ready: MAIN_SKILLS.filter((m) => mainSkillStatus(m, folders).available),
    waiting: MAIN_SKILLS.filter((m) => !mainSkillStatus(m, folders).available),
  };
}

async function newAgent(o: { name?: string; skills?: string; custom?: boolean; chosen?: { provider: string; modelId: string } | null } = {}) {
  const folders = skillList();
  if (o.custom) {
    const agent = await createAgentWizard(io, { db, providers: providerStatus(), localModels: localModels as never, skills: folders });
    say(`\n${style.green("Created")} ${style.bold(agent.name)}.`);
    say(style.dim(`Chat: ${BIN} chat "${agent.name}"   Change it: ${BIN} edit "${agent.name}" --help`));
    return agent;
  }
  const model = (o.chosen ? { ...o.chosen, temperature: 0.3 } : await defaultModel()) as Awaited<ReturnType<typeof defaultModel>> ?? fail(`Set up a model first: ${BIN} setup`);
  const { ready, waiting } = mainSkillsNow();

  let picks: typeof MAIN_SKILLS = [];
  let name = o.name;
  if (o.skills) {
    picks = o.skills.split(",").map((id) => findMainSkill(id) ?? fail(`No main skill "${id}". Main skills: ${MAIN_SKILLS.map((m) => m.id).join(", ")}`));
  } else {
    name ??= (await io.ask(`\n${style.bold("Name your agent")} [My agent]: `)).trim() || "My agent";
    say(`\n${style.bold("Which skills should it have?")} ${style.dim("(numbers like 1,2, or blank for none)")}`);
    ready.forEach((m, i) => say(`  ${style.dim(`${i + 1}.`)} ${m.name} ${style.dim(`- ${m.description}`)}`));
    if (waiting.length) say(style.dim(`  Coming soon: ${waiting.map((m) => m.name).join(", ")}`));
    for (;;) {
      const a = (await io.ask("Skills: ")).trim();
      if (!a) break;
      const nums = a.split(/[\s,]+/).map(Number);
      if (nums.every((n) => Number.isInteger(n) && n >= 1 && n <= ready.length)) { picks = [...new Set(nums)].map((n) => ready[n - 1]); break; }
      say(`  Use numbers from 1 to ${ready.length}.`);
    }
  }
  const { agent, created } = createAgentWithSkills(db, { name: name ?? "My agent", model, picks, folders });
  say(`\n${style.green("Created")} ${style.bold(agent.name)} ${style.dim(`(${agent.model.provider}:${agent.model.modelId}${picks.length ? ` · ${picks.map((m) => m.name).join(", ")}` : ""})`)}`);
  for (const c of created) await testAndTrust(c, true);
  if (picks[0]) say(style.dim(`Try: "${picks[0].tryIt}"`));
  say(style.dim(`Add skills later: ${BIN} edit "${agent.name}" --add-skill <name>   (see ${BIN} skills)`));
  return agent;
}

async function setup() {
  say(`${style.bold("Welcome to Proofhand.")} ${style.dim(`Your agents and keys are kept in ${ROOT}`)}`);
  const picked = await setupWizard(io, {
    fetch: (u, i) => fetch(u, i),
    openUrl: openInBrowser,
    ollamaModels: listOllamaModels,
    saveKey: (k, v) => { upsertEnvFile(envFilePath(), { [k]: v }); process.env[k] = v; },
  });
  if (!picked) return null;
  // The example agent defaults to Claude; move it to the model you just set up if it can't run.
  const seedAgent = repo.getAgent(db, SEED_AGENT_ID);
  const seedProvider = seedAgent && providerStatus().find((p) => p.id === seedAgent.model.provider);
  if (seedAgent && seedProvider && !seedProvider.configured) repo.updateAgent(db, seedAgent.id, { ...seedAgent, model: { ...seedAgent.model, ...picked } });
  say(`${style.green("Ready:")} ${picked.provider}:${picked.modelId}`);
  const agent = await newAgent({ chosen: picked });
  say(style.dim(`Next time, just run ${startCommand()} to chat.`));
  if (await io.confirm("Chat with it now?")) await chat(agent);
  return agent;
}

const needsSetup = () => !providerStatus().some((p) => !p.local && p.configured) && !repo.listAgents(db).some((a) => a.model.provider === "ollama" || a.model.provider === "openai-compatible");

function showAgent(a: ReturnType<typeof findAgent>) {
  say(`${style.bold(a.name)} ${style.dim(short(a.id))}`);
  say(`  model         ${a.model.provider}:${a.model.modelId} ${style.dim(`(temperature ${a.model.temperature}, up to ${a.maxSteps} steps a turn)`)}`);
  say(`  instructions  ${a.systemPrompt.replace(/\s+/g, " ")}`);
  say(`  skills        ${a.skills.join(", ") || "none"}`);
  if (!a.connectionIds.length) say("  connections   none");
  for (const id of a.connectionIds) {
    const c = repo.getConnection(db, id);
    if (!c) { say(style.yellow("  connection    (deleted)")); continue; }
    say(`  connection    ${c.name} ${style.dim(`(${plural(c.tools.length, "tool")}${c.sandbox.enabled ? ", sandboxed" : ""})`)}`);
    for (const t of c.tools) {
      const st = effectiveSetting(a.toolSettings, c.id, t);
      say(style.dim(`      ${!st.enabled ? "off" : st.requireApproval ? "ask" : "run"}  ${c.name}/${t.name}`));
    }
  }
  const v = agentOfflineViolations(db, { provider: a.model.provider, connectionIds: a.connectionIds });
  say(style.dim(`  offline mode  ${v.length ? `would block it: ${v.join(" ")}` : "can run it"}`));
  say(style.dim(`\n  Change a tool: ${BIN} tool "${a.name}" <connection>/<tool> run|ask|off`));
}

function editUsage(name = "<agent>") {
  say(`${BIN} edit "${name}" [options]

  --name <text>                 rename
  --model <provider:model>      e.g. ollama:llama3.2, anthropic:claude-sonnet-5-6
  --temperature <0-2>
  --instructions "<text>"       the system prompt
  --description "<text>"
  --skills a,b                  replace the skill list   (--add-skill x, --remove-skill x)
  --connections a,b             replace connections      (--add-connection x, --remove-connection x)
  --max-steps <1-100>           tool steps per turn

  Tool permissions: ${BIN} tool "${name}" <connection>/<tool> run|ask|off`);
}

// ── Chat ──────────────────────────────────────────────────────────────────────

async function chat(agent: ReturnType<typeof findAgent>, opts: { details?: boolean; wait?: boolean } = {}) {
  const secret = getApprovalSecret();
  assertOfflineAllowed(db, { provider: agent.model.provider, connectionIds: agent.connectionIds });
  let model = getModel(agent.model);
  let current = { ...agent.model };
  const modelKey = `${agent.model.provider}:${agent.model.modelId}`;
  let details = Boolean(opts.details);
  // Stay on the agent's own model when it's busy, waiting longer, instead of moving to a lighter one.
  let waitForModel = Boolean(opts.wait);
  say(`\n${style.bold(agent.name)} ${style.dim(`${modelKey} · ${plural(agent.skills.length, "skill")} · ${plural(agent.connectionIds.length, "connection")}${isOffline(db) ? " · offline mode" : ""}`)}`);
  io.write(style.dim("Connecting… "));
  let runId: string | null = null;
  const newLogger = () => {
    const run = repo.startRun(db, { agentId: agent.id, conversationId: null, model: `${current.provider}:${current.modelId}` });
    runId = run.id;
    let finished = false;
    const logger = {
      event: (type: Parameters<typeof repo.logEvent>[2], payload: unknown) => repo.logEvent(db, run.id, type, payload),
      finish: (p: Parameters<typeof repo.finishRun>[2]) => { if (!finished) { finished = true; openRuns.delete(logger); repo.finishRun(db, run.id, p); } },
    };
    openRuns.add(logger);
    return logger;
  };
  // Connecting to servers is logged as a run only when something went wrong, so `runs` shows chats.
  const setupEvents: { type: Parameters<typeof repo.logEvent>[2]; payload: unknown }[] = [];
  const setup = {
    event: (type: Parameters<typeof repo.logEvent>[2], payload: unknown) => { setupEvents.push({ type, payload }); },
    finish: (p: Parameters<typeof repo.finishRun>[2]) => {
      if (!setupEvents.length && p.status !== "error") return;
      const l = newLogger();
      for (const e of setupEvents) l.event(e.type, e.payload);
      l.finish(p);
    },
  };
  let kit;
  try {
    kit = await assembleAgentTools(db, agent, setup);
  } catch (e) {
    setup.finish({ status: "error", steps: 0, inputTokens: 0, outputTokens: 0, error: (e as Error).message });
    say("");
    throw e;
  }
  setup.finish({ status: "completed", steps: 0, inputTokens: 0, outputTokens: 0 });
  const withheld = setupEvents.filter((e) => e.type === "tool-definition-changed");
  const mcpTools = Object.keys(kit.tools).filter((n) => n !== "load_skill" && n !== "read_skill_file");
  say(style.dim(`${plural(mcpTools.length, "tool")} ready (${kit.approvalRequired.length} ask first).`));
  for (const u of kit.unavailable) {
    say(style.yellow(`Couldn't start "${u.name}", so its tools are left out of this chat: ${u.error.split("\n")[0]}`));
    say(style.dim(`  Check it with: ${BIN} test "${u.name}"   (or ${BIN} doctor)`));
  }
  for (const e of withheld) {
    const p = e.payload as { connection?: string; changed?: string[]; added?: string[] };
    say(style.yellow(`Held back from ${p.connection ?? "a connection"} because they changed: ${[...(p.changed ?? []), ...(p.added ?? [])].join(", ")}. Check with: ${BIN} review "${p.connection}"`));
  }
  say(style.dim("Type a message. /details shows tool inputs, /new starts over, /exit quits. Ctrl+C stops an answer."));

  // Folder grants only for connections that work in ./sandbox, where the paths can be checked.
  const sandboxDir = path.resolve(ROOT, "sandbox");
  const sandboxPrefixes = agent.connectionIds.map((id) => repo.getConnection(db, id)).filter((c) => c && c.transport === "stdio"
    && (c.args ?? []).some((a) => path.resolve(ROOT, a) === sandboxDir)).map((c) => exposedToolName(c!.name, "x").slice(0, -3));
  const grants = folderGrants({ sandbox: sandboxDir, prefixes: sandboxPrefixes, existedBefore: (a) => fs.existsSync(a) });
  const findByName = (dir: string, name: string, depth: number): boolean => {
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === name) return true;
        if (e.isDirectory() && depth > 0 && !e.name.startsWith(".") && e.name !== "node_modules" && findByName(path.join(dir, e.name), name, depth - 1)) return true;
      }
    } catch { /* unreadable: treat as not found */ }
    return false;
  };
  // Where a "saved" answer's files should be: only knowable for agents working in ./sandbox.
  const fileExists = (f: string): boolean | null => {
    if (!sandboxPrefixes.length) return null;
    const cands = path.isAbsolute(f) ? [f] : [path.resolve(sandboxDir, f), path.resolve(ROOT, f)];
    if (cands.some((c) => fs.existsSync(c))) return true;
    if (!/[\\/]/.test(f)) return findByName(sandboxDir, f, 4);
    return false;
  };
  const preloadNames = skillsToPreload(agent.skills);
  const preload = kit.skills.filter((sk) => preloadNames.includes(sk.name));
  const history: ModelMessage[] = [];
  const usage = { input: 0, output: 0 };
  let resumable = false;
  // The self-check compares against everything read in this conversation, so its calls are kept.
  const reviewCalls = new Map<string, import("../src/lib/cli/chat-session").ReviewCall>();
  let jobStart = Date.now();
  const lighter = () => lighterModels(current.provider, current.modelId).flatMap((id) => {
    try {
      const m = getModel({ ...current, modelId: id });
      return [{ model: m, modelId: id, onSwitch: () => { model = m; current = { ...current, modelId: id }; } }];
    } catch { return []; }
  });
  const runTurn = async (line: string, resume: boolean) => {
    turnAbort = new AbortController();
    holdInput(true);
    try {
      return await chatTurn({
        model, agent: { ...agent, model: current }, skills: kit.skills, preload, tools: kit.tools, approvalRequired: kit.approvalRequired,
        approvalSecret: secret, isActionTool: (n) => kit.actionTools.has(n), newLogger,
        onDecision: (d) => appendApproval(db, secret, { runId, toolName: d.toolName, input: d.input, approved: d.approved }),
        abortSignal: turnAbort.signal, fallback: waitForModel ? [] : lighter(), details, resume, grants, fileExists,
        changedFiles: (since) => (sandboxPrefixes.length ? changedTextFiles(sandboxDir, since) : []), review: reviewFn, reviewMessage: reviewNote,
        collect: reviewCalls, jobStartedMs: jobStart,
        ...(waitForModel ? { maxRetries: 8 } : {}),
        label: `${style.bold(agent.name)} › `,
      }, history, line, io);
    } finally { turnAbort = null; holdInput(false); }
  };
  /** Other providers the person has a key for: asked first, since it sends the chat elsewhere and may cost money. */
  const offerOtherProvider = async () => {
    const others = providerStatus().filter((p) => p.configured && !p.local && p.id !== current.provider && p.models.length && !isOffline(db));
    for (const p of others.slice(0, 2)) {
      const id = p.light ?? p.models[0];
      if (!(await io.confirm(`Try this answer on ${p.label} (${id}) instead? It sends this conversation to ${p.label} and may cost money.`))) continue;
      try {
        model = getModel({ ...current, provider: p.id, modelId: id } as typeof current);
        current = { ...current, provider: p.id, modelId: id } as typeof current;
        say(style.dim(`Using ${p.id}:${id} for the rest of this chat. To keep it: ${BIN} edit "${agent.name}" --model ${p.id}:${id}`));
        return true;
      } catch (e) { say(style.red((e as Error).message)); }
    }
    return false;
  };

  const busy = (r: { errorKind?: string }) => r.errorKind === "busy" || r.errorKind === "limit";
  /** One message (or a carry-on), then the busy handling: another provider if they agree, or Enter later. */
  const turn = async (line: string, resume: boolean) => {
    let r = await runTurn(line, resume);
    usage.input += r.usage.input; usage.output += r.usage.output;
    if (busy(r) && (await offerOtherProvider())) {
      r = await runTurn("", true);
      usage.input += r.usage.input; usage.output += r.usage.output;
    }
    resumable = Boolean(r.resumable) || busy(r) || r.errorKind === "stopped";
    if (resumable && r.errorKind !== "steps") say(style.dim(r.errorKind === "stopped" ? "Press Enter to carry on from where it stopped, or type something else." : "Press Enter to try again from where it stopped."));
  };

  for (;;) {
    const line = (await io.ask(`\n${style.bold("you ›")} `)).trim();
    if (!line && resumable) { await turn("", true); continue; }
    if (!line) continue;
    if (line === "/wait") {
      waitForModel = !waitForModel;
      say(style.dim(waitForModel ? `When ${current.modelId} is busy, the chat now waits for it (up to about 4 minutes) instead of moving to a lighter model.` : "When the model is busy, the chat moves to a lighter one again."));
      continue;
    }
    if (line === "/details") { details = !details; say(style.dim(details ? "Showing tool inputs and results." : "Showing tools in plain words.")); continue; }
    if (line === "/exit" || line === "/quit") return;
    if (line === "/new") { history.length = 0; usage.input = usage.output = 0; reviewCalls.clear(); jobStart = Date.now(); say(style.dim("Started a new conversation.")); continue; }
    if (line === "/help") { say(style.dim("/save-test [name]  /new  /exit. Tools that change things ask before they run.")); continue; }
    if (line === "/save-test" || line.startsWith("/save-test ")) {
      try {
        const tc = saveHistoryAsTest(db, { agentId: agent.id, history, model: modelKey, usage, name: line.slice(10).trim() });
        say(`${style.green("Saved test")} "${tc.name}" ${style.dim(`(${short(tc.id)}, ${plural(tc.recording.calls.length, "tool call")}). Replay: ${BIN} replay ${short(tc.id)} --model provider:model`)}`);
      } catch (e) { say(style.red((e as Error).message)); }
      continue;
    }
    if (line.startsWith("/")) { say(style.dim("Commands: /details, /wait, /save-test [name], /new, /exit")); continue; }
    // A message typed after a failed try replaces the unanswered one, so it isn't asked twice.
    if (resumable) { resumable = false; if (history.at(-1)?.role === "user") history.pop(); }
    await turn(line, false);

  }
}

// ── Trying every main skill ───────────────────────────────────────────────────

/** The request each main skill gets in a try run; files are the samples in sandbox/examples. */
const TRY_REQUESTS: Record<string, string> = {
  "website-building": "Make a one-page site for a bakery called Crumb in Hebden Bridge, with opening hours (Tuesday to Saturday 8am to 3pm), three breads with prices, and a contact form.",
  "deep-research": "Should we replace our 14 year old gas boiler or get a heat pump? 1930s semi in Leeds. Report with sources, please.",
  "data-analysis": "examples/orders.csv is our order export. How are we doing, and which channel should we focus on? A report and an Excel file, please.",
  "writing": "Turn my notes in examples/notes.txt into a 700-word blog post.",
  "marketing-campaigns": "Plan a campaign to fill 20 places on my January pottery course (details in examples/notes.txt). Budget £400.",
};
const GO_AHEAD = "Go ahead with your best judgement and finish it now. Don't ask me more questions; note any assumptions in what you hand over.";
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").replace(/\r\x1b\[2K/g, "").replace(/\r/g, "");

function snapshot(dir: string, out = new Map<string, number>(), depth = 6): Map<string, number> {
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth > 0 && e.name !== "node_modules" && !e.name.startsWith(".")) snapshot(p, out, depth - 1); }
      else out.set(p, fs.statSync(p).mtimeMs);
    }
  } catch { /* missing folder */ }
  return out;
}

/**
 * Runs each main skill once on one model, unattended, and saves what happened: the transcript,
 * the files it made, requests, time and errors. Requests are spaced out to stay inside free
 * limits. Changes inside sandbox/ are allowed without asking (the person agrees to that first);
 * anything else is declined.
 */
interface TryJob { key: string; m: (typeof MAIN_SKILLS)[number]; request: string; inputs: string[]; label: string }

/** The jobs a try run can do: each skill's sample request, and the fresh jobs it hasn't seen. */
function tryJobs(set: string, only: string | undefined): TryJob[] {
  const jobs: TryJob[] = [];
  if (set === "samples" || set === "all")
    for (const m of MAIN_SKILLS) jobs.push({ key: m.id, m, request: TRY_REQUESTS[m.id] ?? m.tryIt, inputs: [], label: m.name });
  if (set === "fresh" || set === "all") {
    const file = path.join(PKG, "tests", "fixtures", "try-skills", "jobs.json");
    if (!fs.existsSync(file)) fail(`The fresh jobs aren't in this copy of ${BIN} (${file}).`);
    const fresh = JSON.parse(fs.readFileSync(file, "utf8")) as { skill: string; request: string; files: string[] }[];
    for (const j of fresh) {
      const m = MAIN_SKILLS.find((x) => x.skills.includes(j.skill) || x.id === j.skill);
      if (!m) continue;
      jobs.push({ key: `${m.id}-fresh`, m, request: j.request, inputs: j.files.map((f) => path.join(path.dirname(file), f)), label: `${m.name} (fresh job)` });
    }
  }
  if (!only) return jobs;
  const want = only.split(",").map((x) => x.trim()).filter(Boolean);
  const picked = jobs.filter((j) => want.some((w) => w === j.key || w === j.m.id || j.m.skills.includes(w)));
  if (!picked.length) fail(`No try job matches "${only}". Skills: ${MAIN_SKILLS.map((m) => m.id).join(", ")}; add -fresh for a fresh job, e.g. writing-fresh.`);
  return picked;
}

async function trySkills(o: { model?: string; only?: string; yes?: boolean; paceSeconds?: number; maxRequests?: number; keep?: boolean; set?: string; resume?: string | true }) {
  // Carrying on from an earlier run reuses its folder, its choices, and the jobs it finished.
  let resumeDir: string | null = null;
  if (o.resume) {
    const base = path.join(ROOT, "try-skills");
    const stamps = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => fs.existsSync(path.join(base, d, "run.json"))).sort() : [];
    const stampWanted = o.resume === true ? stamps.at(-1) : o.resume;
    if (!stampWanted || !fs.existsSync(path.join(base, stampWanted, "run.json"))) fail(`No try run to carry on${o.resume === true ? "" : ` called ${o.resume}`}. Runs are in ${base}.`);
    resumeDir = path.join(base, stampWanted!);
    const was = JSON.parse(fs.readFileSync(path.join(resumeDir, "run.json"), "utf8")) as { model: string; set: string; only?: string };
    o = { ...o, model: o.model ?? was.model, set: o.set ?? was.set, only: o.only ?? was.only };
  }
  const set = o.set ?? "samples";
  if (!["samples", "fresh", "all"].includes(set)) fail(`--set is samples, fresh or all.`);
  const [provider, ...rest] = (o.model ?? "google:gemini-3.1-flash-lite").split(":");
  const modelCfg = { provider, modelId: rest.join(":"), temperature: 0.3 } as Parameters<typeof getModel>[0];
  if (!modelCfg.modelId) fail(`--model looks like provider:model, e.g. google:gemini-3.1-flash-lite`);
  getModel(modelCfg); // fails early with the key message if the key is missing
  const folders = listSkills(defaultSkillsDir()).skills;
  const jobs = tryJobs(set, o.only);
  const pace = { minIntervalMs: (o.paceSeconds ?? 7) * 1000, last: 0, requests: 0 };
  const maxRequests = o.maxRequests ?? 120;
  const sandboxDir = path.resolve(ROOT, "sandbox");
  for (const f of ["orders.csv", "notes.txt"]) {
    const to = path.join(sandboxDir, "examples", f);
    const from = path.join(PKG, "sandbox", "examples", f);
    if (!fs.existsSync(to) && fs.existsSync(from)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); }
  }
  const stamp = resumeDir ? path.basename(resumeDir) : new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const outDir = path.join(ROOT, "try-skills", stamp);
  const rowsFile = path.join(outDir, "rows.json");
  const done: Record<string, { row: string; finished: boolean }> = resumeDir && fs.existsSync(rowsFile) ? JSON.parse(fs.readFileSync(rowsFile, "utf8")) : {};
  const todo = jobs.filter((j) => !done[j.key]?.finished);
  if (resumeDir && !todo.length) { say(`Every job in ${stamp} is finished. Summary: ${path.join(outDir, "summary.md")}`); return; }
  say(`${style.bold(resumeDir ? `Carrying on ${stamp}:` : "Trying")} ${todo.map((j) => j.label).join(", ")} on ${provider}:${modelCfg.modelId}.`);
  say(style.dim(`One request each (plus one "go ahead" if it only asks a question), at most one model request every ${pace.minIntervalMs / 1000}s and ${maxRequests} in all, to stay inside free limits.`));
  say(style.dim(`Changes inside ${sandboxDir} are allowed without asking; anything else is declined. Results go to ${outDir}`));
  if (!o.yes && !(await io.confirm("Start?"))) return;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "run.json"), JSON.stringify({ model: `${provider}:${modelCfg.modelId}`, set, only: o.only }, null, 2));
  const secret = getApprovalSecret();
  const record = (key: string, row: string, finished: boolean) => { done[key] = { row, finished }; fs.writeFileSync(rowsFile, JSON.stringify(done, null, 2)); };
  let stopped: string | null = null;
  const madeAgents: string[] = [];
  const madeConnections: string[] = [];
  for (const job of todo) {
    const m = job.m;
    if (stopped) break;
    if (pace.requests >= maxRequests) { stopped = `the request budget (${maxRequests}) is used up`; break; }
    const name = `Try: ${m.name}`;
    let agent = repo.listAgents(db).find((a) => a.name === name);
    if (agent) agent = repo.updateAgent(db, agent.id, { ...agent, model: modelCfg });
    else {
      const made = createAgentWithSkills(db, { name, model: modelCfg, picks: [m], folders });
      agent = made.agent;
      madeAgents.push(agent.id);
      madeConnections.push(...made.created.map((c) => c.id));
    }
    // Each skill works in its own folder for this run, so runs never overwrite each other.
    const workDir = `try-skills/${stamp}/${job.key}`;
    fs.rmSync(path.join(sandboxDir, workDir), { recursive: true, force: true }); // a repeated job starts clean
    fs.mkdirSync(path.join(sandboxDir, workDir), { recursive: true });
    const past = new Date(Date.now() - 60_000); // inputs aren't the agent's work, so the self-check skips them
    for (const f of job.inputs) { const to = path.join(sandboxDir, workDir, path.basename(f)); fs.copyFileSync(f, to); fs.utimesSync(to, past, past); }
    const request = job.inputs.length
      ? `${job.request} The files I mention are in the folder ${workDir} (inside your files folder). Save everything you make there too.`
      : `${job.request} Save everything you make in the folder ${workDir} (inside your files folder).`;
    say(`\n${style.bold(`── ${job.label}`)} ${style.dim(`(agent "${agent.name}")`)}`);
    const transcript: string[] = [];
    const tio = {
      live: false,
      write: (t: string) => { transcript.push(t); stdout.write(t); },
      confirm: async (q: string) => { transcript.push(`${q} → declined (outside the sandbox)\n`); stdout.write(`${q} ${style.yellow("declined: outside the sandbox")}\n`); return false; },
      approve: async (q: string) => { transcript.push(`${q} → allowed (sandbox)\n`); stdout.write(`${q} ${style.green("allowed")}\n`); return "yes" as const; },
    };
    const started = Date.now();
    const before = snapshot(sandboxDir);
    const requestsBefore = pace.requests;
    let error: string | null = null;
    let open: { kind?: string; message: string }[] = [];
    let errorKind: string | undefined;
    let answer = "";
    try {
      const kit = await assembleAgentTools(db, agent, { event: () => {}, finish: () => {} });
      for (const u of kit.unavailable) tio.write(style.yellow(`(couldn't start ${u.name}: ${u.error.split("\n")[0]})\n`));
      const prefixes = agent.connectionIds.map((id) => repo.getConnection(db, id)).filter((c) => c && c.transport === "stdio"
        && (c.args ?? []).some((a) => path.resolve(ROOT, a) === sandboxDir)).map((c) => exposedToolName(c!.name, "x").slice(0, -3));
      // Allowed without a question: calls of sandbox-rooted connections whose paths are all inside the sandbox.
      const inSandbox = (toolName: string, input: unknown) => {
        if (!prefixes.some((p) => toolName.startsWith(`${p}__`))) return null;
        const ps = pathsIn(input);
        return ps && ps.every((x) => { const a = path.resolve(sandboxDir, x); return a.startsWith(sandboxDir + path.sep); }) ? "sandbox" : null;
      };
      const grants = { offer: inSandbox, allowed: inSandbox, grant: () => {} };
      const preload = kit.skills.filter((sk) => skillsToPreload(agent!.skills).includes(sk.name));
      const history: ModelMessage[] = [];
      const tryCalls = new Map<string, import("../src/lib/cli/chat-session").ReviewCall>();
      const fallback = lighterModels(provider, modelCfg.modelId).flatMap((id) => { try { return [{ model: getModel({ ...modelCfg, modelId: id }), modelId: id }]; } catch { return []; } });
      const run = (text: string, resume: boolean) => chatTurn({
        model: getModel(modelCfg), agent: agent!, skills: kit.skills, preload, tools: kit.tools, approvalRequired: kit.approvalRequired,
        approvalSecret: secret, isActionTool: (n) => kit.actionTools.has(n), grants, pace, fallback, resume,
        changedFiles: (since) => changedTextFiles(sandboxDir, since), review: reviewFn, reviewMessage: reviewNote,
        collect: tryCalls, jobStartedMs: started,
        newLogger: () => {
          const r = repo.startRun(db, { agentId: agent!.id, conversationId: null, model: `${provider}:${modelCfg.modelId}` });
          let done = false;
          return { event: (t: Parameters<typeof repo.logEvent>[2], p: unknown) => repo.logEvent(db, r.id, t, p), finish: (p: Parameters<typeof repo.finishRun>[2]) => { if (!done) { done = true; repo.finishRun(db, r.id, p); } } };
        },
        onDecision: (d) => appendApproval(db, secret, { runId: null, toolName: d.toolName, input: d.input, approved: d.approved }),
        label: `${agent!.name} › `,
      }, history, text, tio);
      tio.write(`you › ${request}\n`);
      let r = await run(request, false);
      for (let extra = 0; extra < 2 && pace.requests < maxRequests; extra++) {
        const wrote = [...snapshot(sandboxDir)].some(([f, t]) => before.get(f) !== t);
        if (r.errorKind === "steps" || r.resumable) { tio.write(style.dim("(carrying on)\n")); r = await run("", true); continue; }
        if (!r.error && !wrote && extra === 0) { tio.write(`you › ${GO_AHEAD}\n`); r = await run(GO_AHEAD, false); continue; }
        break;
      }
      error = r.error;
      errorKind = r.errorKind;
      answer = r.text;
      open = r.openProblems ?? [];
    } catch (e) { error = (e as Error).message; tio.write(style.red(`Error: ${error}\n`)); }
    const after = snapshot(sandboxDir);
    const changed = [...after].filter(([f, t]) => before.get(f) !== t).map(([f]) => f);
    const filesDir = path.join(outDir, job.key);
    for (const f of changed) { const to = path.join(filesDir, path.relative(sandboxDir, f)); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(f, to); }
    const secs = Math.round((Date.now() - started) / 1000);
    const used = pace.requests - requestsBefore;
    fs.writeFileSync(path.join(outDir, `${job.key}.md`), `# ${job.label}\n\nRequest: ${request}\n\nModel: ${provider}:${modelCfg.modelId} · ${secs}s · ${used} model requests${error ? ` · error: ${error}` : ""}\n\nFiles made or changed (copies in ${job.key}/):\n${changed.map((f) => `- ${path.relative(sandboxDir, f)}`).join("\n") || "- none"}\n\n## Self-check\n\n${open.length ? open.map((p) => `- ${p.kind ? `[${p.kind}] ` : ""}${p.message}`).join("\n") : "Nothing flagged at the end."}\n\n## Transcript\n\n\`\`\`\n${stripAnsi(transcript.join(""))}\n\`\`\`\n\n## Last answer\n\n${answer}\n`);
    const limited = errorKind === "limit" || errorKind === "key";
    if (limited) stopped = errorKind === "key" ? "the model refused the key" : "the key's limit was reached";
    record(job.key, `| ${job.label} | ${error ? "error" : changed.length ? "made files" : "no files"} | ${secs}s | ${used} | ${changed.length} | ${error ? "" : open.length ? `${open.length} open: ${[...new Set(open.map((p) => p.kind ?? "other"))].join(", ")}` : "passed"} | ${(error ?? "").replace(/\|/g, "/").slice(0, 120)} |`, !limited);
    say(style.dim(`\n${job.label}: ${secs}s, ${plural(used, "request")}, ${plural(changed.length, "file")}${error ? `, error` : ""}. Saved to ${path.join(outDir, `${job.key}.md`)}`));
  }
  if (!o.keep) { // leave no "Try:" agents or connections behind (use --keep to chat with them later)
    await closeAllPooledClients();
    for (const id of madeAgents) repo.deleteAgent(db, id);
    for (const id of madeConnections) if (!repo.listAgents(db).some((a) => a.connectionIds.includes(id))) repo.deleteConnection(db, id);
  }
  const rows = jobs.map((j) => done[j.key]?.row ?? `| ${j.label} | not run yet | | | | | |`);
  const left = jobs.filter((j) => !done[j.key]?.finished).length;
  const again = `${BIN} try-skills --resume ${stamp}`;
  const summary = `# Skill try run ${stamp}\n\nModel: ${provider}:${modelCfg.modelId} · jobs: ${set}${o.only ? ` (${o.only})` : ""} · ${pace.requests} model requests this time\n\n| Job | Result | Time | Requests | Files | Self-check | Error |\n|---|---|---|---|---|---|---|\n${rows.join("\n")}\n${left ? `\n${left} not finished${stopped ? ` (stopped: ${stopped})` : ""}. To carry on later: \`${again}\`\n` : ""}`;
  fs.writeFileSync(path.join(outDir, "summary.md"), summary);
  say(`\n${summary}\n${style.green("Saved:")} ${path.join(outDir, "summary.md")}`);
  if (stopped) say(style.yellow(`Stopped because ${stopped}. ${stopped.includes("limit") ? "When it resets, carry" : "Carry"} on with: ${again}`));
}

// ── Connections ───────────────────────────────────────────────────────────────

async function testAndTrust(c: ReturnType<typeof findConnection>, quiet = false) {
  if (isOffline(db)) {
    const v = agentOfflineViolations(db, { provider: "ollama", connectionIds: [c.id] }).filter((x) => x.includes(`"${c.name}"`));
    if (v.length) { say(style.yellow(`Offline mode won't run it: ${v.join(" ")}`)); return; }
  }
  io.write(style.dim(`Testing ${c.name}… `));
  try {
    const tools = await testConnection(c);
    repo.recordConnectionTest(db, c.id, { tools });
    const t = trustTools(db, c.id, tools);
    say(`${style.green("works")}: ${plural(tools.length, "tool")}`);
    if (quiet) return;
    for (const tool of tools) say(style.dim(`  ${tool.annotations?.readOnlyHint ? "  " : "! "}${tool.name}`));
    say(style.dim("  (! = asks before running unless you change it)"));
    if (t.changed.length || t.added.length) {
      say(style.yellow(`${plural(t.changed.length + t.added.length, "tool")} changed or appeared since you accepted this server, and agents won't get them until you check: ${BIN} review "${c.name}"`));
    }
  } catch (e) {
    repo.recordConnectionTest(db, c.id, { error: (e as Error).message });
    say(style.red(`failed: ${(e as Error).message}`));
    if (e instanceof SignInRequiredError) { say(style.dim(`Sign in: ${BIN} signin "${c.name}"`)); return; }
    say(style.dim(`The connection is saved. Fix the server and run ${BIN} test "${c.name}", or remove it: ${BIN} disconnect "${c.name}"`));
  }
}

/** Is a program available, the way a server would be started (PATH, and PATHEXT on Windows)? */
function onPath(command: string) {
  if (path.isAbsolute(command)) return fs.existsSync(command);
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""];
  return (process.env.PATH ?? "").split(path.delimiter).some((dir) => exts.some((e) => dir && fs.existsSync(path.join(dir, command + e))));
}

function openInBrowser(url: string) {
  try {
    const { command, args } = browserCommand(process.platform, url);
    spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  } catch { /* the printed link is enough */ }
}

async function signIn(c: ReturnType<typeof findConnection>) {
  if (!c.oauth) fail(`"${c.name}" doesn't use a browser sign-in.`);
  say(`Signing in to ${c.name}. Your browser should open; if it doesn't, open this link:`);
  await authorizeConnection(db, c.id, {
    onUrl: (url) => { say(`\n  ${url}\n`); openInBrowser(url); say(style.dim("Waiting for you to finish in the browser (Ctrl+C to stop)…")); },
  });
  say(style.green("Signed in."));
}

async function review(c: ReturnType<typeof findConnection>, accept: boolean) {
  io.write(style.dim(`Asking ${c.name} for its tools… `));
  const live = await testConnection(c);
  repo.recordConnectionTest(db, c.id, { tools: live });
  if (!repo.hasToolPins(db, c.id)) { repo.setToolPins(db, c.id, live); say(`accepted ${plural(live.length, "tool")} (first use).`); return; }
  const d = comparePins(live, repo.getToolPins(db, c.id));
  if (!d.changed.length && !d.added.length && !d.removed.length) { say(`${style.green("no changes")}: ${plural(live.length, "tool")} match what you accepted.`); return; }
  say("");
  for (const { tool, pinned } of d.changed) {
    say(`${style.yellow("changed")} ${tool.name}`);
    if ((pinned.description ?? "") !== (tool.description ?? "")) say(style.dim(`  was: ${pinned.description ?? ""}\n  now: ${tool.description ?? ""}`));
    if (JSON.stringify(pinned.inputSchema) !== JSON.stringify(tool.inputSchema)) say(style.dim(`  inputs was: ${JSON.stringify(pinned.inputSchema)}\n  inputs now: ${JSON.stringify(tool.inputSchema)}`));
    if (JSON.stringify(pinned.annotations ?? {}) !== JSON.stringify(tool.annotations ?? {})) say(style.dim(`  hints was: ${JSON.stringify(pinned.annotations ?? {})}\n  hints now: ${JSON.stringify(tool.annotations ?? {})}`));
  }
  for (const t of d.added) say(`${style.yellow("new")}     ${t.name} ${style.dim(t.description ?? "")}`);
  for (const n of d.removed) say(`${style.dim("removed")} ${n}`);
  say(style.dim("\nChanged and new tools are held back from agents until you accept them. A tool description that changes can carry new instructions for the model, so read it first."));
  if (accept || (await io.confirm(`Accept the current tools of "${c.name}"?`))) {
    repo.setToolPins(db, c.id, live);
    say(style.green("Accepted."));
  }
}

// ── Models, tests, privacy ────────────────────────────────────────────────────

async function probe(key: string | undefined) {
  const m = parseModelKey(key);
  assertOfflineAllowed(db, { provider: m.provider, connectionIds: [] });
  say(style.dim(`Checking ${m.provider}:${m.modelId} with small tool-calling tasks. This can take a few minutes on a local model.`));
  const results = await runProbes(getModel({ ...m, temperature: 0 }));
  for (const r of results) {
    say(`${r.pass ? style.green("pass") : style.red("fail")} ${r.label} ${style.dim(`${(r.ms / 1000).toFixed(1)}s${r.repaired ? `, ${r.repaired} repaired` : ""}${r.pass ? "" : ` · ${r.detail}`}`)}`);
  }
  repo.saveProbe(db, m.provider, m.modelId, results);
  say(`${results.filter((r) => r.pass).length}/${results.length} passed. ${style.dim(`Shown in ${BIN} models.`)}`);
}

async function replay(ref: string | undefined, modelKey: string | undefined) {
  const tc = findTest(ref);
  const key = modelKey ?? tc.model;
  parseModelKey(key);
  say(style.dim(`Replaying "${tc.name}" on ${key}. Recorded tool results are reused, nothing that changes things runs.`));
  const run = await replayTestCase(db, tc.id, key);
  const r = run.result;
  const diff = diffToolCalls(tc.recording.calls, r.calls.map((c) => ({ toolName: c.toolName, input: c.input })));
  for (const d of diff) {
    if (d.kind === "same") say(`${style.green("same   ")} ${d.actual.toolName}`);
    else if (d.kind === "changed") say(`${style.yellow("changed")} ${d.actual.toolName} ${style.dim(`was ${JSON.stringify(d.expected.input)} now ${JSON.stringify(d.actual.input)}`)}`);
    else if (d.kind === "missing") say(`${style.red("missing")} ${d.expected.toolName} ${style.dim(JSON.stringify(d.expected.input))}`);
    else say(`${style.yellow("extra  ")} ${d.actual.toolName} ${style.dim(JSON.stringify(d.actual.input))}`);
  }
  if (!diff.length) say(style.dim("No tool calls either time."));
  const blocked = r.calls.filter((c) => c.source === "blocked").length;
  if (blocked) say(style.dim(`${plural(blocked, "new call")} to tools that change things were blocked, not run.`));
  const prices = repo.getPrices(db);
  const before = costOf({ input: tc.inputTokens, output: tc.outputTokens }, prices[tc.model] ?? null);
  const after = costOf(r.usage, prices[key] ?? null);
  const money = (c: number | null) => (c === null ? "" : ` ($${c.toFixed(4)})`);
  say(style.dim(`tokens: recorded ${tc.inputTokens}/${tc.outputTokens}${money(before)}, now ${r.usage.input}/${r.usage.output}${money(after)} · ${plural(r.steps, "step")}`));
  if (r.error) say(style.red(r.error));
  say(`\n${style.bold("Final answer")}\n${r.text || style.dim("(none)")}`);
}

// ── Help ──────────────────────────────────────────────────────────────────────

function help() {
  const agents = repo.listAgents(db);
  say(`${style.bold("Proofhand")} · agents from an LLM, skills and MCP connectors, in your terminal
${agents.length ? style.dim(`Your agents: ${agents.map((a) => a.name).join(", ")}`) : style.dim(`No agents yet. Start with: ${BIN} new`)}

${style.bold("Agents")}
  setup                              pick a model and save its key (runs by itself the first time)
  new                                create an agent: a name and its main skills
  new ${MAIN_SKILLS.map((m) => m.id).join(",")} [--name X]   the same without questions
  new --custom                       choose model, microskills and connections yourself
  (no command)                       chat with your agent; asks which if you have several
  try-skills [--set samples|fresh|all] [--only a,b] [--resume [run]] [--model p:m] [--yes] [--keep]
                                   run each main skill's jobs and save the results
  chat [agent] [--details] [--wait]  chat (/details, /wait, /save-test, /new, /exit inside)
  agents                             list agents
  show <agent>                       model, skills, connections and each tool's permission
  edit <agent> --model p:m ...       change it (edit <agent> --help for all options)
  tool <agent> <conn>/<tool> run|ask|off   one tool's permission
  delete <agent>
  export <agent> [--zip]             Agent Plugin folder in exports/
  import <folder>                    install an Agent Plugin (skills, servers, agent)
  serve <agent> [--config]           run the agent as an MCP server (stdio), or print the config

${style.bold("Skills")}
  skills                             main skills and microskills
  skills new <name>                  start a SKILL.md

${style.bold("Connections (MCP servers)")}
  connectors [word]                  ready-made ones: Google, Microsoft, website builders, …
  connect <id>                       add one from that list (asks only what it needs)
  connect                            add any other server (command or URL)
  signin <connection>                sign in again when a sign-in expired or was revoked
  connections                        list them
  test <connection>                  connect and list its tools
  review <connection> [--yes]        see tools that changed since you accepted them
  sandbox <connection> on|off        run a local server in a sandbox (Linux bwrap, macOS sandbox-exec)
  disconnect <connection>

${style.bold("Models")}
  models                             providers, keys, local models and check scores
  probe <provider:model>             check how well a model calls tools
  price <provider:model> <in> <out>  $ per million tokens, for cost estimates (or: off)

${style.bold("Tests")}
  tests [agent]                      saved conversations
  replay <test> [--model p:m]        rerun a test on any model and compare tool calls
  delete-test <test>

${style.bold("Privacy and logs")}
  runs [n]                           recent runs with tokens and errors
  log <run>                          everything that happened in one run
  approvals [n]                      your allow/deny decisions, with a tamper check
  offline [on|off]                   only local models and servers
  network [clear]                    every host contacted, and what offline mode blocked

${style.bold("Problems?")}
  doctor                             check everything and say how to fix it

Your agents, keys (.env.local) and files are in ${ROOT}`);
}

// ── Commands ──────────────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const cmd = argv[0] ?? "";
const { positional, flags } = parseArgs(argv.slice(1));
const arg = positional.join(" ").trim() || undefined;

try {
  switch (cmd) {
    case "":
      if (needsSetup()) await setup();
      else {
        say(style.dim(`(${BIN} help lists everything else)`));
        await chat(await pickAgent(), { details: Boolean(flags.details), wait: Boolean(flags.wait) });
      }
      break;
    case "setup":
      await setup();
      break;
    case "doctor": {
      const { skills, invalid } = listSkills(defaultSkillsDir());
      say(style.dim("Checking your setup…"));
      const findings = await runDoctor(db, {
        nodeVersion: process.versions.node, platform: process.platform, home: ROOT,
        writable: (d) => { try { fs.accessSync(d, fs.constants.W_OK); return true; } catch { return false; } },
        env: process.env, skills, invalidSkills: invalid,
        checkKey: (p, k) => checkKey(p, k),
        ollamaModels: listOllamaModels,
        onPath, signedIn: isSignedIn,
        approvalLogOk: () => verifyApprovalLog(db, getApprovalSecret()).ok,
      });
      let area = "";
      for (const f of findings) {
        if (f.area !== area) { area = f.area; say(`\n${style.bold(area)}`); }
        const mark = f.status === "ok" ? style.green("✓") : f.status === "warn" ? style.yellow("!") : style.red("✗");
        say(`  ${mark} ${f.title}${f.detail ? style.dim(` · ${f.detail}`) : ""}`);
        if (f.fix && f.status !== "ok") say(`      ${f.fix}`);
      }
      const bad = findings.filter((f) => f.status === "fail").length;
      say(bad ? `\n${style.red(`${bad} problem${bad === 1 ? "" : "s"} to fix.`)}` : `\n${style.green("Everything looks good.")}`);
      if (bad) process.exitCode = 1;
      break;
    }
    case "help":
    case "--help":
    case "-h":
      help();
      break;

    case "new": {
      if (needsSetup()) { await setup(); break; }
      const a = await newAgent({ name: typeof flags.name === "string" ? flags.name : undefined, skills: typeof flags.skills === "string" ? flags.skills : positional.join(",") || undefined, custom: Boolean(flags.custom) });
      if (await io.confirm("Chat with it now?")) await chat(a);
      break;
    }
    case "chat":
      await chat(arg ? findAgent(arg) : await pickAgent(), { details: Boolean(flags.details), wait: Boolean(flags.wait) });
      break;
    case "agents":
    case "list": {
      const agents = repo.listAgents(db);
      if (!agents.length) say(`No agents yet. Create one: ${BIN} new`);
      for (const a of agents) say(`${style.bold(a.name)} ${style.dim(`${a.model.provider}:${a.model.modelId} · skills: ${a.skills.join(", ") || "none"} · ${plural(a.connectionIds.length, "connection")}`)}`);
      break;
    }
    case "show":
      showAgent(findAgent(arg));
      break;
    case "edit": {
      if (flags.help || !Object.keys(flags).length) { editUsage(positional[0]); break; }
      let target = findAgent(positional[0]);
      if (typeof flags["add-skill"] === "string") {
        const rest: string[] = [];
        for (const id of flags["add-skill"].split(",").map((x) => x.trim()).filter(Boolean)) {
          const m = findMainSkill(id);
          if (!m) { rest.push(id); continue; }
          const r = attachMainSkill(db, target, m, skillList());
          target = r.agent;
          say(`${style.green("Added")} ${m.name}${r.created.length ? style.dim(` with ${r.created.map((c) => c.name).join(", ")}`) : ""}.`);
          for (const c of r.created) await testAndTrust(c, true);
        }
        if (rest.length) flags["add-skill"] = rest.join(","); else delete flags["add-skill"];
      }
      if (!Object.keys(flags).length) break;
      const saved = applyAgentEdits(db, target, flags, skillList());
      say(`${style.green("Saved")} ${saved.name}.`);
      if (positional.length > 1) say(style.yellow(`Ignored "${positional.slice(1).join(" ")}". Put names with spaces in quotes.`));
      break;
    }
    case "tool": {
      const [name, ref, mode] = positional;
      if (!ref || !mode) fail(`Usage: ${BIN} tool <agent> <connection>/<tool> run|ask|off`);
      setToolPermission(db, findAgent(name), ref, mode);
      say(`${style.green("Saved")}: ${ref} ${mode === "run" ? "runs without asking" : mode === "ask" ? "asks first" : "is off"}.`);
      break;
    }
    case "delete": {
      const a = findAgent(arg);
      if (flags.yes || (await io.confirm(`Delete "${a.name}" and its run history?`))) { repo.deleteAgent(db, a.id); say("Deleted."); }
      break;
    }
    case "export": {
      const a = findAgent(arg);
      const out = exportAgent(db, a.id);
      say(`${style.green("Exported")} ${path.relative(ROOT, out.dir)}/`);
      for (const n of out.warnings) say(style.dim(`  ${n}`));
      if (flags.zip) {
        const file = `${out.dir}.zip`;
        fs.writeFileSync(file, zipFolder(out.dir));
        say(`${style.green("Zipped")} ${path.relative(ROOT, file)}`);
      }
      break;
    }
    case "import": {
      if (!arg) fail(`Usage: ${BIN} import <plugin folder>`);
      const dir = path.resolve(process.env.AB_CALLER_CWD ?? ROOT, arg!);
      const r = importPlugin(db, dir);
      say(`${style.green("Imported")} ${plural(r.skills.length, "skill")}, ${plural(r.connections.length, "connection")}${r.agentId ? `, agent "${repo.getAgent(db, r.agentId)?.name}"` : ""}.`);
      for (const n of r.notes) say(style.dim(`  ${n}`));
      if (r.connections.length) say(style.dim(`  Nothing has run yet. Test each server before use: ${BIN} test <connection>`));
      break;
    }
    case "serve": {
      const a = findAgent(arg);
      if (flags.config) {
        say(JSON.stringify({ mcpServers: { [a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")]: {
          command: process.execPath, args: [path.join(PKG, "bin", "proofhand.mjs"), "serve", a.name],
        } } }, null, 2));
        say(style.dim("Paste into your MCP client's config. Tools that change things are refused unless they run without asking."));
        break;
      }
      const tsx = path.join(findModuleDir("tsx", PKG) ?? fail("tsx isn't installed. Reinstall Proofhand."), "dist", "cli.mjs");
      const child = spawn(process.execPath, [tsx, "--conditions=react-server", path.join(PKG, "scripts", "mcp-serve.ts"), a.id], { stdio: "inherit" });
      process.exitCode = await new Promise<number>((res) => child.on("exit", (code) => res(code ?? 1)));
      break;
    }

    case "skills": {
      if (positional[0] === "new") {
        const name = positional[1];
        if (!name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) fail("Skill names are lowercase words joined by hyphens, e.g. weekly-report.");
        const dir = path.join(defaultSkillsDir(), name!);
        if (fs.existsSync(dir)) fail(`skills/${name}/ already exists.`);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Say what this skill does and when the agent should use it. The agent sees only this line until it loads the skill.\n---\n\n# ${name}\n\n1. Step one.\n2. Step two.\n`);
        say(`${style.green("Created")} skills/${name}/SKILL.md. Edit it, then: ${BIN} edit <agent> --add-skill ${name}`);
        break;
      }
      const { skills, invalid } = listSkills(defaultSkillsDir());
      const { ready, waiting } = mainSkillsNow();
      say(style.bold("Main skills"));
      for (const m of ready) say(`  ${m.id.padEnd(20)} ${m.name} ${style.dim(`- ${m.description}`)}`);
      for (const m of waiting) say(style.dim(`  ${m.id.padEnd(20)} ${m.name} - coming soon`));
      const inMain = new Set(MAIN_SKILLS.flatMap((m) => m.skills));
      say(`\n${style.bold("Microskills")} ${style.dim("(small single tasks)")}`);
      for (const sk of skills.filter((x) => !UPCOMING_MAIN_SKILL_FOLDERS.includes(x.name) && !MAIN_SKILLS.some((m) => m.skills.length === 1 && m.skills[0] === x.name))) say(`  ${sk.name.padEnd(20)} ${style.dim(sk.description.length > 100 ? `${sk.description.slice(0, 99)}…` : sk.description)}${inMain.has(sk.name) ? style.dim(" (part of a main skill)") : ""}`);
      for (const sk of invalid) say(style.yellow(`  ${sk.folder}: ${sk.error}`));
      say(style.dim(`\nAdd one to an agent: ${BIN} edit <agent> --add-skill <name>`));
      break;
    }

    case "connect": {
      let c;
      if (arg) {
        const entry = findConnector(arg) ?? fail(`No connector "${arg}". See: ${BIN} connectors ${arg}`);
        const input = await catalogWizard(io, db, entry);
        if (process.platform === "win32" && input.sandbox?.enabled) {
          input.sandbox = { ...input.sandbox, enabled: false };
          say(style.yellow("This connector suggests a sandbox, which isn't available on Windows. It will run as you."));
        }
        const { connection, moved } = saveCatalogConnection(db, input);
        c = connection;
        if (moved.length) say(style.dim(`Moved ${moved.join(", ")} to .env.local.`));
        if (c.sandbox.enabled) say(style.dim("Runs in the sandbox, as this connector suggests."));
        if (c.oauth) await signIn(c);
      } else {
        c = await connectWizard(io, {
          db, sandboxAvailable: process.platform === "linux" || process.platform === "darwin",
          saveSecrets: (vars) => upsertEnvFile(envFilePath(), vars),
        });
      }
      await testAndTrust(c);
      say(style.dim(`Give it to an agent: ${BIN} edit <agent> --add-connection "${c.name}"`));
      break;
    }
    case "connectors": {
      const found = searchCatalog(arg);
      if (!found.length) { say(`No connector matches "${arg}".`); break; }
      let cat = "";
      for (const e of found) {
        if (e.category !== cat) { cat = e.category; say(`\n${style.bold(cat)}`); }
        say(`  ${e.id.padEnd(18)} ${e.name} ${style.dim(`- ${e.description} (${catalogNeeds(e)})`)}`);
      }
      say(style.dim(`\nAdd one: ${BIN} connect <id>. Not listed? ${BIN} connect asks for any command or URL.`));
      break;
    }
    case "signin":
      await signIn(findConnection(arg));
      await testAndTrust(findConnection(arg));
      break;
    case "connections": {
      const all = repo.listConnections(db);
      if (!all.length) say(`No connections yet. Add one: ${BIN} connect`);
      for (const c of all) say(`${style.bold(c.name)} ${style.dim(c.transport === "stdio" ? `${c.command} ${c.args.join(" ")}${c.sandbox.enabled ? " · sandboxed" : ""}` : c.url)} ${style.dim(`· ${plural(c.tools.length, "tool")}`)}${c.lastError ? ` ${style.red(c.lastError)}` : ""}`);
      break;
    }
    case "test":
      await testAndTrust(findConnection(arg));
      break;
    case "review":
      await review(findConnection(arg), Boolean(flags.yes));
      break;
    case "sandbox": {
      const [name, mode] = positional;
      const c = findConnection(name);
      if (c.transport !== "stdio") fail("Only local (command) servers can be sandboxed.");
      if (mode !== "on" && mode !== "off") { say(`${c.name}: sandbox ${c.sandbox.enabled ? `on${c.sandbox.network ? ", network allowed" : ", no network"}` : "off"}. Change: ${BIN} sandbox "${c.name}" on|off [--network] [--write <path,...>]`); break; }
      const sandbox = mode === "off" ? { ...c.sandbox, enabled: false } : {
        ...DEFAULT_SANDBOX, enabled: true, network: Boolean(flags.network),
        writablePaths: typeof flags.write === "string" ? flags.write.split(",").map((p) => path.resolve(process.env.AB_CALLER_CWD ?? ROOT, p.trim())) : c.sandbox.writablePaths,
      };
      repo.updateConnection(db, c.id, { ...c, sandbox });
      say(`${style.green("Saved")}: sandbox ${mode}. Check it still starts: ${BIN} test "${c.name}"`);
      break;
    }
    case "disconnect": {
      const c = findConnection(arg);
      if (flags.yes || (await io.confirm(`Remove "${c.name}"? Agents using it lose its tools.`))) { repo.deleteConnection(db, c.id); say("Removed."); }
      break;
    }

    case "models": {
      const probes = repo.listProbes(db);
      for (const p of providerStatus()) {
        const installed = p.local ? await localModels(p.id) : [];
        say(`${p.configured ? style.green("●") : style.dim("○")} ${style.bold(p.label)} ${style.dim(`${p.id} · ${p.configured ? (p.local ? (installed.length ? `installed: ${installed.join(", ")}` : "no server found") : "key set") : `set ${p.envKey} in .env.local`}`)}`);
        for (const pr of probes.filter((x) => x.provider === p.id)) say(style.dim(`    checked ${pr.modelId}: ${pr.passed}/${pr.total} passed`));
      }
      say(style.dim(`\nCheck a model before you rely on it: ${BIN} probe <provider:model>`));
      break;
    }
    case "probe":
      await probe(arg);
      break;
    case "try-skills":
      if (needsSetup()) { await setup(); break; }
      await trySkills({
        model: typeof flags.model === "string" ? flags.model : undefined, only: typeof flags.only === "string" ? flags.only : arg,
        set: typeof flags.set === "string" ? flags.set : undefined,
        resume: typeof flags.resume === "string" ? flags.resume : flags.resume ? true : undefined,
        yes: Boolean(flags.yes), keep: Boolean(flags.keep), paceSeconds: typeof flags.pace === "string" ? Number(flags.pace) : undefined,
        maxRequests: typeof flags["max-requests"] === "string" ? Number(flags["max-requests"]) : undefined,
      });
      break;
    case "price": {
      const [key, inp, out] = positional;
      const m = parseModelKey(key);
      if (inp === "off") { repo.setPrice(db, m.provider, m.modelId, null); say("Price removed."); break; }
      const i = Number(inp), o = Number(out);
      if (!Number.isFinite(i) || !Number.isFinite(o) || i < 0 || o < 0) {
        const cur = repo.getPrices(db)[key!];
        say(cur ? `${key}: $${cur.inputPerMTok} in, $${cur.outputPerMTok} out per million tokens.` : `Usage: ${BIN} price ${key} <$ per million input tokens> <$ per million output tokens>`);
        break;
      }
      repo.setPrice(db, m.provider, m.modelId, { inputPerMTok: i, outputPerMTok: o });
      say(`${style.green("Saved")}: ${key} $${i} in, $${o} out per million tokens.`);
      break;
    }

    case "tests": {
      const agent = arg ? findAgent(arg) : null;
      const all = repo.listTestCases(db, agent?.id);
      if (!all.length) say(`No tests yet. In a chat, type /save-test to keep the conversation as one.`);
      for (const t of all) say(`${style.dim(short(t.id))} ${style.bold(t.name)} ${style.dim(`${repo.getAgent(db, t.agentId)?.name ?? "?"} · ${t.model} · ${plural(t.recording.turns.length, "turn")}, ${plural(t.recording.calls.length, "tool call")}`)}`);
      break;
    }
    case "replay":
      await replay(positional[0], typeof flags.model === "string" ? flags.model : undefined);
      break;
    case "delete-test": {
      const t = findTest(arg);
      repo.deleteTestCase(db, t.id);
      say(`Deleted "${t.name}".`);
      break;
    }

    case "runs": {
      const n = Math.min(100, Math.max(1, Number(arg) || 10));
      for (const r of repo.listRuns(db, n)) {
        const mark = r.status === "completed" ? style.green("✓") : r.status === "error" ? style.red("✗") : r.status === "awaiting-approval" ? style.yellow("?") : style.yellow("…");
        say(`${mark} ${style.dim(short(r.id))} ${style.dim(new Date(r.startedAt).toLocaleString())} ${r.agentName} ${style.dim(`${r.model} · ${plural(r.steps, "step")} · ${r.inputTokens}/${r.outputTokens} tokens`)}${r.status === "awaiting-approval" ? style.dim(" · stopped to ask you") : ""}${r.error ? ` ${style.red(r.error)}` : ""}`);
      }
      break;
    }
    case "log": {
      if (!arg) fail(`Usage: ${BIN} log <run id from ${BIN} runs>`);
      const run = repo.listRuns(db, 1000).find((r) => r.id.startsWith(arg!)) ?? fail(`No run "${arg}".`);
      say(`${style.bold(run.agentName)} ${style.dim(`${run.model} · ${run.status} · ${new Date(run.startedAt).toLocaleString()}`)}`);
      for (const e of repo.getRunEvents(db, run.id)) {
        const p = JSON.stringify(e.payload);
        say(`${style.dim(new Date(e.createdAt).toLocaleTimeString())} ${e.type} ${style.dim(p.length > 300 ? `${p.slice(0, 299)}…` : p)}`);
      }
      break;
    }
    case "approvals": {
      const v = verifyApprovalLog(db, getApprovalSecret());
      say(v.ok ? style.green(`Log intact: ${plural(v.entries, "decision")}, none altered or removed.`) : style.red(`Log altered at entry ${v.brokenAt} of ${v.entries}.`));
      for (const e of listApprovals(db, Math.min(500, Number(arg) || 20))) {
        const inp = JSON.stringify(e.input);
        say(`${e.approved ? style.green("allowed") : style.red("denied ")} ${style.dim(new Date(e.createdAt).toLocaleString())} ${e.toolName} ${style.dim(inp.length > 120 ? `${inp.slice(0, 119)}…` : inp)}`);
      }
      break;
    }
    case "offline":
      if (arg === "on" || arg === "off") repo.setSetting(db, "offline", arg === "on" ? "1" : "0");
      say(`Offline mode is ${isOffline(db) ? "on: agents only use models and servers on this computer" : "off"}.`);
      break;
    case "network": {
      if (arg === "clear") { repo.clearEgress(db); say("Cleared."); break; }
      const rows = repo.listEgress(db);
      if (!rows.length) say("No outbound requests recorded yet.");
      for (const r of rows) say(`${r.host} ${style.dim(`${plural(r.requests, "request")}${r.blocked ? `, ${r.blocked} blocked` : ""} · last ${new Date(r.lastSeen).toLocaleString()}`)}`);
      say(style.dim("Requests made by this program. Local MCP servers run as separate programs and aren't counted; sandbox them to cut their network."));
      break;
    }

    default:
      say(style.red(`Unknown command "${cmd}".\n`));
      help();
      process.exitCode = 1;
  }
} catch (e) {
  if (e instanceof EndOfInput) say();
  else if (e instanceof UserError || (e instanceof Error && !process.env.DEBUG)) {
    say(style.red((e as Error).message));
    const m = /"([^"]+)" needs you to sign in/.exec((e as Error).message);
    if (m) say(style.dim(`Sign in: ${BIN} signin "${m[1]}"`));
    process.exitCode = 1;
  } else throw e;
} finally {
  rl?.close();
  await closeAllPooledClients();
}
process.exit(process.exitCode ?? 0);
