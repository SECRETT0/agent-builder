/**
 * Shared start-up for the terminal tools (cli.ts, mcp-serve.ts). Import this before anything
 * from src/lib, because data/, skills/, sandbox/ and .env.local are found from the cwd.
 *
 * - AGENT_BUILDER_PACKAGE: this package's folder (code, node_modules, bundled skills).
 * - The working folder becomes your home folder (see src/lib/home.ts), ~/.agent-builder by
 *   default, so `npx` updates never touch your agents or keys.
 * - AB_CALLER_CWD keeps the folder the person ran the command from, for paths they type.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chooseHome, prepareHome } from "../src/lib/home";

const pkg = path.resolve(import.meta.dirname, "..");
process.env.AGENT_BUILDER_PACKAGE = pkg;
process.env.AB_CALLER_CWD ??= process.env.INIT_CWD ?? process.cwd();
const home = chooseHome(pkg, process.env, os.homedir());
process.env.AGENT_BUILDER_HOME = home;
process.env.PROOFHAND_HOME = home;
prepareHome(pkg, home);
process.chdir(home);
if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");
