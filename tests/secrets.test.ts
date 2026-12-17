import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractSecrets, upsertEnvFile, parseEnvFile } from "@/lib/secrets";

describe("extractSecrets", () => {
  it("moves_literal_secret_values_to_named_env_references", () => {
    const r = extractSecrets("My GitHub", "env", { GITHUB_TOKEN: "ghp_abc123", LOG_LEVEL: "debug", API_KEY: "${MY_KEY}" });
    expect(r.values).toEqual({ GITHUB_TOKEN: "${AB_MY_GITHUB_ENV_GITHUB_TOKEN}", LOG_LEVEL: "debug", API_KEY: "${MY_KEY}" });
    expect(r.moved).toEqual([{ name: "AB_MY_GITHUB_ENV_GITHUB_TOKEN", value: "ghp_abc123" }]);
  });
  it("catches_secret_looking_values_under_innocent_names_and_auth_headers", () => {
    const r = extractSecrets("srv", "header", { Authorization: "Bearer eyJhbGciOi.xyz", "X-Trace": "on", "X-Thing": "sk-ant-api03-abcdefghijklmnop" });
    expect(r.moved.map((m: any) => m.name)).toEqual(["AB_SRV_HEADER_AUTHORIZATION", "AB_SRV_HEADER_X_THING"]);
    expect(r.values["X-Trace"]).toBe("on");
  });
});

describe(".env.local editing", () => {
  it("adds_and_replaces_variables_without_touching_other_lines", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "env-")), ".env.local");
    fs.writeFileSync(file, "# keys\nANTHROPIC_API_KEY=sk-1\nAB_X=old\n");
    upsertEnvFile(file, { AB_X: "new value", AB_Y: 'has "quotes"' });
    expect(parseEnvFile(file)).toEqual({ ANTHROPIC_API_KEY: "sk-1", AB_X: "new value", AB_Y: 'has "quotes"' });
    expect(fs.readFileSync(file, "utf8")).toContain("# keys");
    if (process.platform !== "win32") expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });
  it("returns_nothing_for_a_missing_file", () => {
    expect(parseEnvFile("/nonexistent/.env.local")).toEqual({});
  });
});

import { openDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { moveConnectionSecrets } from "@/lib/secrets";

describe("moveConnectionSecrets", () => {
  it("rewrites_stored_connections_so_the_database_no_longer_holds_the_secret", () => {
    const db = openDb(":memory:");
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "env-")), ".env.local");
    const c = repo.createConnection(db, { name: "gh", transport: "http", command: "", args: [], env: {}, url: "http://localhost:1/mcp", headers: { Authorization: "Bearer supersecretvalue" } });
    const moved = moveConnectionSecrets(db, file);
    expect(moved).toEqual(["AB_GH_HEADER_AUTHORIZATION"]);
    expect(repo.getConnection(db, c.id)!.headers.Authorization).toBe("${AB_GH_HEADER_AUTHORIZATION}");
    expect(JSON.stringify(db.prepare("SELECT * FROM connections").all())).not.toContain("supersecretvalue");
    expect(parseEnvFile(file).AB_GH_HEADER_AUTHORIZATION).toBe("Bearer supersecretvalue");
  });
});
