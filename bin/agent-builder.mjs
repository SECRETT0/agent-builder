#!/usr/bin/env node
// `agent-builder` command (after `npm link` in this folder): runs scripts/cli.ts with tsx.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const tsx = createRequire(path.join(root, "package.json")).resolve("tsx/cli");
const child = spawn(process.execPath, [tsx, "--conditions=react-server", path.join(root, "scripts", "cli.ts"), ...process.argv.slice(2)], { stdio: "inherit" });
child.on("exit", (code, signal) => process.exit(signal ? 1 : code ?? 0));
