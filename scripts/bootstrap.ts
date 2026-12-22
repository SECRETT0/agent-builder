/**
 * Shared start-up for the terminal tools (cli.ts, mcp-serve.ts): work from the project
 * folder whatever the caller's cwd, and load .env.local.
 * AB_CALLER_CWD keeps the folder the person ran the command from, for paths they type.
 * Import this before anything from src/lib, because data/ and skills/ paths come from the cwd.
 */
import fs from "node:fs";
import path from "node:path";

process.env.AB_CALLER_CWD ??= process.env.INIT_CWD ?? process.cwd();
process.chdir(path.resolve(import.meta.dirname, ".."));
if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");
