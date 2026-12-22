/**
 * Agent Builder in the terminal. Same database, skills, connections and safety rules as the
 * web app (approvals, tool pinning, offline mode, run log), without a browser.
 *
 *   npm run cli                 pick an agent to chat with, or create one
 *   npm run cli -- new          create an agent: model, skills, connections
 *   npm run cli -- chat <name>  chat with an agent
 *   npm run cli -- help         everything else
 */
import "./bootstrap";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import type { ModelMessage } from "ai";

const { getDb } = await import("../src/lib/db");
const repo = await import("../src/lib/repo");
const { providerStatus, listOllamaModels, listCompatibleModels, getModel } = await import("../src/lib/models");
const { defaultSkillsDir, listSkills } = await import("../src/lib/skills");
const { createAgentWizard, editAgentWizard, connectWizard, parseChoice } = await import("../src/lib/cli/wizard");
const { chatTurn, style } = await import("../src/lib/cli/chat-session");
const { assembleAgentTools } = await import("../src/lib/agent-tools");
const { assertOfflineAllowed, isOffline, agentOfflineViolations } = await import("../src/lib/offline-service");
const { installEgressGuard } = await import("../src/lib/egress-install");
const { getApprovalSecret } = await import("../src/lib/approval-secret");
const { appendApproval } = await import("../src/lib/approval-log");
const { testConnection, closeAllPooledClients } = await import("../src/lib/mcp");
const { trustTools } = await import("../src/lib/trust");
const { envFilePath, upsertEnvFile } = await import("../src/lib/secrets");

installEgressGuard();
const db = getDb();
const rl = readline.createInterface({ input: stdin, output: stdout, terminal: stdin.isTTY });
// Read through the line iterator, which buffers, so piped input (scripts, tests) isn't lost
// between questions the way rl.question() would lose it.
const lines = rl[Symbol.asyncIterator]();

const io = {
  write: (s: string) => { stdout.write(s); },
  ask: async (q: string) => {
    stdout.write(q);
    const next = await lines.next();
    if (next.done) throw new EndOfInput();
    if (!stdin.isTTY) stdout.write(`${next.value}\n`); // echo piped answers so transcripts read naturally
    return next.value;
  },
  confirm: async (q: string) => {
    for (;;) {
      const a = (await io.ask(`${q} [y/N] `)).trim().toLowerCase();
      if (a === "" || a === "n" || a === "no") return false;
      if (a === "y" || a === "yes") return true;
    }
  },
};
class EndOfInput extends Error {}

const localModels = async (p: string) =>
  p === "ollama" ? (await listOllamaModels()).models : p === "openai-compatible" ? (await listCompatibleModels()).models : [];

function findAgent(nameOrId: string) {
  const all = repo.listAgents(db);
  const t = nameOrId.trim().toLowerCase();
  return repo.getAgent(db, nameOrId) ?? all.find((a) => a.name.toLowerCase() === t) ?? all.find((a) => a.name.toLowerCase().startsWith(t)) ?? null;
}

async function chooseAgent() {
  const agents = repo.listAgents(db);
  io.write(`\n${style.bold("Agents")}\n`);
  agents.forEach((a, i) => io.write(`  ${style.dim(`${i + 1}.`)} ${a.name} ${style.dim(`${a.model.provider}:${a.model.modelId}`)}\n`));
  io.write(`  ${style.dim(`${agents.length + 1}.`)} Create a new agent\n`);
  for (;;) {
    const c = parseChoice(await io.ask(`Choose [1]: `) || "1", agents.length + 1);
    if (c) return c[0] === agents.length ? null : agents[c[0]];
  }
}

const wizardContext = () => ({
  db, providers: providerStatus(), localModels: localModels as never,
  skills: listSkills(defaultSkillsDir()).skills.map(({ name, description }) => ({ name, description })),
});

async function newAgent() {
  const agent = await createAgentWizard(io, wizardContext());
  io.write(`\n${style.green("Created")} ${style.bold(agent.name)}. Chat later with: npm run cli -- chat "${agent.name}"\n`);
  return agent;
}

async function chat(agent: NonNullable<ReturnType<typeof findAgent>>) {
  const secret = getApprovalSecret();
  let model;
  try {
    assertOfflineAllowed(db, { provider: agent.model.provider, connectionIds: agent.connectionIds });
    model = getModel(agent.model);
  } catch (e) {
    io.write(style.red(`${(e as Error).message}\n`));
    return;
  }
  io.write(`\n${style.bold(agent.name)} ${style.dim(`${agent.model.provider}:${agent.model.modelId} · ${agent.skills.length} skills · ${agent.connectionIds.length} connections${isOffline(db) ? " · offline mode" : ""}`)}\n`);
  io.write(style.dim("Connecting… "));
  let runId: string | null = null;
  const newLogger = () => {
    const run = repo.startRun(db, { agentId: agent.id, conversationId: null, model: `${agent.model.provider}:${agent.model.modelId}` });
    runId = run.id;
    let finished = false;
    return {
      event: (type: Parameters<typeof repo.logEvent>[2], payload: unknown) => repo.logEvent(db, run.id, type, payload),
      finish: (p: Parameters<typeof repo.finishRun>[2]) => { if (!finished) { finished = true; repo.finishRun(db, run.id, p); } },
    };
  };
  let kit;
  try {
    const setup = newLogger();
    kit = await assembleAgentTools(db, agent, setup);
    setup.finish({ status: "completed", steps: 0, inputTokens: 0, outputTokens: 0 });
  } catch (e) {
    io.write(style.red(`\n${(e as Error).message}\n`));
    return;
  }
  const mcpTools = Object.keys(kit.tools).filter((n) => n !== "load_skill" && n !== "read_skill_file");
  io.write(style.dim(`${mcpTools.length} tools ready (${kit.approvalRequired.length} ask first).\n`));
  io.write(style.dim("Type a message. /new starts over, /exit quits.\n"));

  const history: ModelMessage[] = [];
  for (;;) {
    const line = (await io.ask(`\n${style.bold("you ›")} `)).trim();
    if (!line) continue;
    if (line === "/exit" || line === "/quit") return;
    if (line === "/new") { history.length = 0; io.write(style.dim("Started a new conversation.\n")); continue; }
    if (line === "/help") { io.write(style.dim("/new starts a new conversation, /exit quits. Tools that change things ask before they run.\n")); continue; }
    io.write(`${style.bold(agent.name)} › `);
    await chatTurn({
      model: model!, agent, skills: kit.skills, tools: kit.tools, approvalRequired: kit.approvalRequired,
      approvalSecret: secret, isActionTool: (n) => kit.actionTools.has(n), newLogger,
      onDecision: (d) => appendApproval(db, secret, { runId, toolName: d.toolName, input: d.input, approved: d.approved }),
    }, history, line, io);
  }
}

async function connect() {
  const c = await connectWizard(io, {
    db, sandboxAvailable: process.platform === "linux" || process.platform === "darwin",
    saveSecrets: (vars) => upsertEnvFile(envFilePath(), vars),
  });
  if (isOffline(db)) {
    const v = agentOfflineViolations(db, { provider: "ollama", connectionIds: [c.id] }).filter((x) => x.includes(`"${c.name}"`));
    if (v.length) { io.write(style.yellow(`Saved, but offline mode won't run it: ${v.join(" ")}\n`)); return; }
  }
  io.write(style.dim("Testing… "));
  try {
    const tools = await testConnection(c);
    repo.recordConnectionTest(db, c.id, { tools });
    trustTools(db, c.id, tools);
    io.write(`${style.green("works")}: ${tools.length} tools\n`);
    for (const t of tools) io.write(style.dim(`  ${t.annotations?.readOnlyHint ? "  " : "! "}${t.name}\n`));
    io.write(style.dim("  (! = asks before running)\n"));
  } catch (e) {
    repo.recordConnectionTest(db, c.id, { error: (e as Error).message });
    io.write(style.red(`failed: ${(e as Error).message}\n`) + style.dim("The connection is saved; fix it in the web app or remove it with: npm run cli -- disconnect <name>\n"));
  }
}

function help() {
  io.write(`${style.bold("Agent Builder")} in the terminal

  npm run cli                      choose an agent to chat with, or create one
  npm run cli -- new               create an agent (model, skills, connections)
  npm run cli -- chat <agent>      chat with an agent by name
  npm run cli -- agents            list agents
  npm run cli -- show <agent>      an agent's model, skills, connections and tools
  npm run cli -- edit <agent>      change model, skills, connections, instructions or tool permissions
  npm run cli -- delete <agent>    delete an agent
  npm run cli -- runs [n]          the last n runs (default 10) with tokens and errors
  npm run cli -- skills            list skills in skills/
  npm run cli -- connect           add an MCP server
  npm run cli -- connections       list MCP servers
  npm run cli -- disconnect <name> remove an MCP server
  npm run cli -- models            providers, keys and installed local models
  npm run cli -- offline [on|off]  show or change offline mode

Keys go in .env.local. The web app (npm run dev) uses the same data.
`);
}

const [cmd = "", ...rest] = process.argv.slice(2);
const arg = rest.join(" ").trim();
try {
  switch (cmd) {
    case "": {
      const a = repo.listAgents(db).length ? await chooseAgent() : null;
      await chat(a ?? (await newAgent()));
      break;
    }
    case "new": {
      const a = await newAgent();
      if (await io.confirm("Chat with it now?")) await chat(a);
      break;
    }
    case "chat": {
      const a = arg ? findAgent(arg) : await chooseAgent();
      if (arg && !a) { io.write(style.red(`No agent called "${arg}". Try: npm run cli -- agents\n`)); process.exitCode = 1; break; }
      await chat(a ?? (await newAgent()));
      break;
    }
    case "agents":
    case "list":
      for (const a of repo.listAgents(db)) io.write(`${style.bold(a.name)} ${style.dim(`${a.model.provider}:${a.model.modelId} · skills: ${a.skills.join(", ") || "none"} · ${a.connectionIds.length} connections`)}\n`);
      break;
    case "show":
    case "edit":
    case "delete": {
      const a = arg ? findAgent(arg) : await chooseAgent();
      if (!a) { io.write(style.red(arg ? `No agent called "${arg}".\n` : "No agent chosen.\n")); process.exitCode = 1; break; }
      if (cmd === "edit") { const saved = await editAgentWizard(io, a, wizardContext()); io.write(`${style.green("Saved")} ${saved.name}.\n`); break; }
      if (cmd === "delete") {
        if (await io.confirm(`Delete "${a.name}" and its run history?`)) { repo.deleteAgent(db, a.id); io.write("Deleted.\n"); }
        break;
      }
      io.write(`${style.bold(a.name)}\n  model        ${a.model.provider}:${a.model.modelId} (temperature ${a.model.temperature}, up to ${a.maxSteps} steps)\n  instructions ${a.systemPrompt}\n  skills       ${a.skills.join(", ") || "none"}\n`);
      const v = agentOfflineViolations(db, { provider: a.model.provider, connectionIds: a.connectionIds });
      for (const id of a.connectionIds) {
        const c = repo.getConnection(db, id);
        if (!c) continue;
        io.write(`  connection   ${c.name} ${style.dim(`(${c.tools.length} tools${c.sandbox.enabled ? ", sandboxed" : ""})`)}\n`);
        const { effectiveSetting } = await import("../src/lib/tool-policy");
        for (const t of c.tools) {
          const st = effectiveSetting(a.toolSettings, c.id, t);
          io.write(style.dim(`    ${!st.enabled ? "off " : st.requireApproval ? "ask " : "run "} ${t.name}\n`));
        }
      }
      io.write(style.dim(`  offline mode ${v.length ? `would block it: ${v.join(" ")}` : "can run it"}\n`));
      break;
    }
    case "runs": {
      const n = Math.min(100, Math.max(1, Number(arg) || 10));
      for (const r of repo.listRuns(db, n)) {
        const mark = r.status === "completed" ? style.green("✓") : r.status === "error" ? style.red("✗") : style.yellow("…");
        io.write(`${mark} ${style.dim(new Date(r.startedAt).toLocaleString())} ${r.agentName} ${style.dim(`${r.model} · ${r.steps} steps · ${r.inputTokens}/${r.outputTokens} tokens`)}${r.error ? ` ${style.red(r.error)}` : ""}\n`);
      }
      break;
    }
    case "skills": {
      const { skills, invalid } = listSkills(defaultSkillsDir());
      for (const s of skills) io.write(`${style.bold(s.name)} ${style.dim(`- ${s.description}`)}\n`);
      for (const s of invalid) io.write(style.yellow(`${s.folder}: ${s.error}\n`));
      break;
    }
    case "connect":
      await connect();
      break;
    case "connections":
      for (const c of repo.listConnections(db)) io.write(`${style.bold(c.name)} ${style.dim(c.transport === "stdio" ? `${c.command} ${c.args.join(" ")}${c.sandbox.enabled ? " · sandboxed" : ""}` : c.url)} ${style.dim(`· ${c.tools.length} tools`)}\n`);
      break;
    case "disconnect": {
      const c = repo.listConnections(db).find((x) => x.name.toLowerCase() === arg.toLowerCase());
      if (!c) { io.write(style.red(`No connection called "${arg}".\n`)); process.exitCode = 1; break; }
      if (await io.confirm(`Remove "${c.name}"? Agents using it lose its tools.`)) { repo.deleteConnection(db, c.id); io.write("Removed.\n"); }
      break;
    }
    case "models": {
      for (const p of providerStatus()) {
        const installed = p.local ? await localModels(p.id) : [];
        io.write(`${p.configured ? style.green("●") : style.dim("○")} ${style.bold(p.label)} ${style.dim(p.configured ? (p.local ? (installed.length ? `installed: ${installed.join(", ")}` : "no server found") : "key set") : `set ${p.envKey} in .env.local`)}\n`);
      }
      break;
    }
    case "offline":
      if (arg === "on" || arg === "off") repo.setSetting(db, "offline", arg === "on" ? "1" : "0");
      io.write(`Offline mode is ${isOffline(db) ? "on: agents only use models and servers on this computer" : "off"}.\n`);
      break;
    case "help":
    case "--help":
    case "-h":
      help();
      break;
    default:
      io.write(style.red(`Unknown command "${cmd}".\n\n`));
      help();
      process.exitCode = 1;
  }
} catch (e) {
  if (!(e instanceof EndOfInput)) throw e;
  io.write("\n");
} finally {
  rl.close();
  await closeAllPooledClients();
}
process.exit(process.exitCode ?? 0);
