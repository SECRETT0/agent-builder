import { describe, it, expect } from "vitest";
import { CONNECTOR_CATALOG, catalogConnection, findConnector, type CatalogEntry } from "@/lib/connector-catalog";
import { extractSecrets } from "@/lib/secrets";

const each = CONNECTOR_CATALOG.map((e) => [e.id, e] as const);
/** Plausible answers for everything an entry asks. */
const answersFor = (e: CatalogEntry) => ({
  params: Object.fromEntries((e.params ?? []).map((p) => [p.key, p.default ?? "abc"])),
  env: Object.fromEntries((e.env ?? []).map((f) => [f.name, "value-1234"])),
  headers: Object.fromEntries((e.headers ?? []).map((f) => [f.name, "value-1234"])),
  clientId: "client-1",
  clientSecret: "secret-1",
});

describe("connector catalogue", () => {
  it("has_unique_kebab_case_ids", () => {
    const ids = CONNECTOR_CATALOG.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it.each(each)("%s_becomes_a_complete_connection", (_id, e) => {
    const c = catalogConnection(e, answersFor(e));
    expect(JSON.stringify(c)).not.toMatch(/(?<!\$)\{\w+\}/);
    expect(e.docs).toMatch(/^https:\/\//);
    if (e.transport === "http") expect(new URL(c.url).protocol).toBe("https:");
    else expect(c.command).not.toBe("");
    expect(e.auth === "oauth").toBe(Boolean(e.oauth));
    if (e.oauth?.client === "own-app") expect(e.setup?.join(" ")).toMatch(/http:\/\/localhost:41733\/oauth\/callback/);
  });

  it.each(each.filter(([, e]) => e.command === "npx"))("%s_pins_an_exact_package_version", (_id, e) => {
    expect(e.args![0]).toBe("-y");
    expect(e.args![1]).toMatch(/^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+$/);
  });

  it.each(each.filter(([, e]) => e.url?.includes("{")))("%s_keeps_answers_out_of_the_host_name", (_id, e) => {
    const params = Object.fromEntries(e.params!.map((p) => [p.key, "x@evil.example/?a=b#c"]));
    expect(new URL(catalogConnection(e, { params }).url).host).toBe(new URL(e.url!.replace(/\{\w+\}/g, "x")).host);
  });

  // A secret the redaction rules miss would be stored in the database as plain text.
  it.each(each.filter(([, e]) => [...(e.env ?? []), ...(e.headers ?? [])].some((f) => f.secret)))("%s_secrets_are_moved_to_the_env_file", (_id, e) => {
    const c = catalogConnection(e, answersFor(e));
    for (const [kind, list, values] of [["env", e.env, c.env], ["header", e.headers, c.headers]] as const) {
      const secret = (list ?? []).filter((f) => f.secret).map((f) => f.name);
      const { values: stored } = extractSecrets(c.name, kind, values);
      for (const name of secret) expect(stored[name]).toMatch(/^\$\{AB_\w+\}$/);
    }
  });
});

describe("catalogConnection", () => {
  it("finds_by_id_and_names_the_connection", () => {
    expect(findConnector(" Notion ")?.name).toBe("Notion");
    expect(findConnector("nope")).toBeUndefined();
    expect(catalogConnection(findConnector("notion")!).name).toBe("notion");
    expect(catalogConnection(findConnector("notion")!, { name: "work notes" }).name).toBe("work notes");
  });

  it("applies_the_header_format_literally", () => {
    const c = catalogConnection(findConnector("github")!, { headers: { Authorization: " ghp_a$&b " } });
    expect(c.headers).toEqual({ Authorization: "Bearer ghp_a$&b" });
  });

  it("leaves_out_optional_fields_and_reports_missing_required_ones", () => {
    expect(catalogConnection(findConnector("exa")!).headers).toEqual({});
    expect(() => catalogConnection(findConnector("github")!)).toThrow(/GitHub needs a value for "GitHub personal access token"/);
    expect(() => catalogConnection(findConnector("supabase")!)).toThrow(/Project reference/);
    expect(() => catalogConnection(findConnector("google-sheets")!)).toThrow(/Client ID/);
    expect(() => catalogConnection(findConnector("google-sheets")!, { clientId: "x" })).toThrow(/Client secret/);
  });

  it("sets_up_sign_in_per_service", () => {
    expect(catalogConnection(findConnector("notion")!, { clientId: "ignored" }).oauth).toEqual({});
    expect(catalogConnection(findConnector("asana")!, { clientId: "a", clientSecret: "b" }).oauth).toEqual({ clientId: "a", clientSecret: "b", scope: "" });
    expect(catalogConnection(findConnector("slack")!, { clientId: "a" }).oauth).toMatchObject({ clientId: "a" });
    expect(catalogConnection(findConnector("github")!, { headers: { Authorization: "x" } }).oauth).toBeNull();
  });
});

describe("this package's own servers", () => {
  it("skip_tool_review_only_when_started_exactly_as_the_catalogue_does", async () => {
    const { isOwnBundledServer, findConnector, catalogConnection } = await import("@/lib/connector-catalog");
    const site = catalogConnection(findConnector("site-check")!) as never as { transport: string; command: string; args: string[]; env: Record<string, string> };
    expect(isOwnBundledServer(site)).toBe(true);
    expect(isOwnBundledServer({ ...site, args: site.args.map((a) => (a === "./sandbox" ? "./my-sites" : a)) })).toBe(true); // another folder
    expect(isOwnBundledServer({ ...site, args: [...site.args, "--extra"] })).toBe(false);
    expect(isOwnBundledServer({ ...site, args: site.args.map((a) => (a === "./sandbox" ? "--import=x.js" : a)) })).toBe(false);
    expect(isOwnBundledServer({ ...site, env: { NODE_OPTIONS: "--require x" } })).toBe(false);
    expect(isOwnBundledServer({ ...site, command: "bash" })).toBe(false);
    const files = catalogConnection(findConnector("files")!) as never as typeof site;
    expect(isOwnBundledServer(files)).toBe(false); // third-party, even though it ships with the package
  });
});
