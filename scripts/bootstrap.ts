/**
 * Shared start-up for the terminal tools (cli.ts, mcp-serve.ts): work from the project
 * folder whatever the caller's cwd, load .env.local the way Next.js does, and keep telemetry off.
 * Import this before anything from src/lib, because data/ and skills/ paths come from the cwd.
 */
import fs from "node:fs";
import path from "node:path";

process.chdir(path.resolve(import.meta.dirname, ".."));
if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");
process.env.NEXT_TELEMETRY_DISABLED = "1";
