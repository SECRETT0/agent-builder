#!/usr/bin/env node
// `agent-builder` command (after `npm link` in this folder): runs scripts/cli.ts with tsx.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [major] = process.versions.node.split(".").map(Number);
if (major < 22) {
  console.error(`Agent Builder needs Node.js 22 or newer (24 recommended); this is ${process.versions.node}. Get the LTS from https://nodejs.org`);
  process.exit(1);
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = createRequire(path.join(root, "package.json")).resolve("tsx/cli");
const child = spawn(process.execPath, [tsx, "--conditions=react-server", path.join(root, "scripts", "cli.ts"), ...process.argv.slice(2)], { stdio: "inherit" });
child.on("exit", (code, signal) => process.exit(signal ? 1 : code ?? 0));
