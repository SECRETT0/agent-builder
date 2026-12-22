/**
 * The workbench: checking tools for the main skills, as a local MCP server.
 *
 *   node --import tsx scripts/workbench.ts ./sandbox [--for website] [--allow-network]
 *
 * --for offers only the tools one main skill needs: website, research, writing, data, campaign.
 *
 * It only reads and writes inside the given folder. --allow-network lets it fetch Google
 * Fonts for page checks and open the links in a research ledger; without it, it makes no
 * network requests at all.
 *
 * To run one tool by hand and print the result (images go to the given folder):
 *   node --import tsx scripts/workbench.ts ./sandbox --run check_page '{"path":"site/index.html"}' [--images out]
 */
import fs from "node:fs";
import path from "node:path";
import { createWorkbenchServer, TOOL_SETS, type ToolSet } from "../src/workbench/server";

const argv = process.argv.slice(2);
const take = (flag: string, n: number) => { const i = argv.indexOf(flag); return i < 0 ? null : argv.splice(i, n + 1).slice(1); };
const allowNetwork = take("--allow-network", 0) !== null;
const only = take("--for", 1)?.[0] as ToolSet | undefined;
const images = take("--images", 1)?.[0];
const run = take("--run", 2);
const dir = argv[0];
if (!dir || !fs.existsSync(dir) || (only && !(only in TOOL_SETS))) {
  console.error(`Usage: node --import tsx scripts/workbench.ts <folder> [--for ${Object.keys(TOOL_SETS).join("|")}] [--allow-network]`);
  process.exit(2);
}

const server = createWorkbenchServer({ dir, allowNetwork, only });
if (!run) {
  const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
  await server.connect(new StdioServerTransport());
} else {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "cli", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const r = await client.callTool({ name: run[0], arguments: JSON.parse(run[1] ?? "{}") }, undefined, { timeout: 180_000 });
  let n = 0;
  for (const c of r.content as { type: string; text?: string; data?: string }[]) {
    if (c.type === "text") console.log(c.text);
    else if (images && c.data) {
      fs.mkdirSync(images, { recursive: true });
      const f = path.join(images, `${path.basename(images)}-${++n}.jpg`);
      fs.writeFileSync(f, Buffer.from(c.data, "base64"));
      console.log(`Saved ${f}`);
    }
  }
  await client.close();
  process.exit(r.isError ? 1 : 0);
}
