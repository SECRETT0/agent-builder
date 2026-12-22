import type { Db } from "./db";
import * as repo from "./repo";

export const SEED_CONNECTION_ID = "seed-filesystem";
export const SEED_AGENT_ID = "seed-page-summarizer";

/**
 * Example data: the official MCP filesystem server limited to ./sandbox, and an agent that
 * uses it with the summarize-webpage skill. The skill itself lives in skills/ on disk.
 * Safe to call repeatedly: existing rows are left as they are.
 */
export function seed(db: Db) {
  if (!repo.getConnection(db, SEED_CONNECTION_ID)) {
    repo.createConnection(
      db,
      {
        name: "filesystem",
        transport: "stdio",
        // `node` + the locally installed package works offline and on Windows (where `npx` needs a shell).
        command: "node",
        args: ["node_modules/@modelcontextprotocol/server-filesystem/dist/index.js", "./sandbox"],
        env: {},
        url: "",
        headers: {},
        // Sandbox off by default because it needs bwrap (Linux) or a Mac; turn it on in the connection form.
        sandbox: { enabled: false, network: false, writablePaths: ["./sandbox"] },
      },
      SEED_CONNECTION_ID,
    );
  }
  if (!repo.getAgent(db, SEED_AGENT_ID)) {
    repo.createAgent(
      db,
      {
        name: "Page Summarizer",
        description: "Summarizes web pages saved in ./sandbox, and saves summaries there with your approval.",
        systemPrompt:
          "You help the user understand web pages. You can only see files in the sandbox folder through your filesystem tools. " +
          "Be concise and never invent page content. When a tool call is not approved, do not retry it; tell the user what you would have done.",
        model: { provider: "anthropic", modelId: "claude-sonnet-5-5", temperature: 0.3 },
        skills: ["summarize-webpage"],
        connectionIds: [SEED_CONNECTION_ID],
        maxSteps: 10,
      },
      SEED_AGENT_ID,
    );
  }
}

/** First-run convenience: seed an empty database so the first `agent-builder` run has a working example. */
export function seedIfEmpty(db: Db) {
  const empty = (db.prepare("SELECT (SELECT COUNT(*) FROM agents) + (SELECT COUNT(*) FROM connections) AS n").get() as { n: number }).n === 0;
  if (empty) seed(db);
}
