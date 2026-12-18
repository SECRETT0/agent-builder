import { describe, it, expect } from "vitest";
import { isLoopbackUrl, offlineViolations } from "@/lib/offline";
import { guardFetch } from "@/lib/egress";
import { DEFAULT_SANDBOX } from "@/lib/sandbox";

const conn = (over: object) => ({ name: "c", transport: "stdio" as const, url: "", sandbox: DEFAULT_SANDBOX, ...over });

describe("loopback urls", () => {
  it("accepts_only_this_machine", () => {
    for (const u of ["http://localhost:11434/api", "http://127.0.0.1:1", "http://127.8.0.1", "http://[::1]:3000/x"]) expect(isLoopbackUrl(u), u).toBe(true);
    for (const u of ["https://api.anthropic.com", "http://192.168.1.4:11434", "http://localhost.evil.com", "not a url", "http://0.0.0.0"]) expect(isLoopbackUrl(u), u).toBe(false);
  });
});

describe("offline violations", () => {
  const local = { provider: "ollama", localUrl: "http://localhost:11434/api" };
  it("allows_a_local_model_and_a_sandboxed_stdio_server_without_network", () => {
    expect(offlineViolations({ ...local, connections: [conn({ sandbox: { enabled: true, network: false, writablePaths: [] } })] })).toEqual([]);
  });
  it("refuses_cloud_models_and_remote_ollama", () => {
    expect(offlineViolations({ provider: "anthropic", localUrl: null, connections: [] })[0]).toMatch(/anthropic/i);
    expect(offlineViolations({ provider: "ollama", localUrl: "http://gpu-box:11434/api", connections: [] })[0]).toMatch(/gpu-box/);
    expect(offlineViolations({ provider: "openai-compatible", localUrl: "http://127.0.0.1:1234/v1", connections: [] })).toEqual([]);
  });
  it("refuses_remote_http_servers_and_stdio_servers_that_could_reach_the_network", () => {
    const v = offlineViolations({
      ...local,
      connections: [
        conn({ name: "remote", transport: "http", url: "https://mcp.example.com/mcp" }),
        conn({ name: "local-http", transport: "http", url: "http://127.0.0.1:9000/mcp" }),
        conn({ name: "bare" }),
        conn({ name: "netty", sandbox: { enabled: true, network: true, writablePaths: [] } }),
      ],
    });
    expect(v).toHaveLength(3);
    expect(v.join("\n")).toMatch(/remote/);
    expect(v.join("\n")).toMatch(/bare/);
    expect(v.join("\n")).toMatch(/netty/);
  });
});

describe("egress guard", () => {
  const fake = async (u: string | URL | Request) => new Response(String(u));
  it("records_each_host_and_passes_requests_through", async () => {
    const seen: [string, boolean][] = [];
    const f = guardFetch(fake as typeof fetch, { offline: () => false, record: (h, blocked) => seen.push([h, blocked]) });
    expect(await (await f("https://api.example.com/v1")).text()).toBe("https://api.example.com/v1");
    await f(new URL("http://localhost:11434/api/tags"));
    expect(seen).toEqual([["api.example.com", false], ["localhost:11434", false]]);
  });
  it("blocks_non_loopback_hosts_in_offline_mode", async () => {
    const seen: [string, boolean][] = [];
    const f = guardFetch(fake as typeof fetch, { offline: () => true, record: (h, blocked) => seen.push([h, blocked]) });
    await expect(f("https://api.example.com/v1")).rejects.toThrow(/offline mode blocked/i);
    await f(new Request("http://127.0.0.1:9/x"));
    expect(seen).toEqual([["api.example.com", true], ["127.0.0.1:9", false]]);
  });
});
