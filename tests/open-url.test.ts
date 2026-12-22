import { describe, it, expect } from "vitest";
import { browserCommand } from "@/lib/cli/open-url";

const url = "https://login.example.com/authorize?client_id=a&redirect_uri=http%3A%2F%2Flocalhost%3A41733&state=x^y";

describe("opening a sign-in link", () => {
  it("passes_the_whole_link_on_windows_without_going_through_cmd", () => {
    const { command, args } = browserCommand("win32", url);
    expect(command).not.toMatch(/cmd/i);
    expect(args.at(-1)).toBe(url);
  });
  it("uses_open_on_macos_and_xdg_open_on_linux", () => {
    expect(browserCommand("darwin", url)).toEqual({ command: "open", args: [url] });
    expect(browserCommand("linux", url)).toEqual({ command: "xdg-open", args: [url] });
  });
  it("refuses_anything_but_http_links", () => {
    expect(() => browserCommand("win32", "file:///C:/Windows/System32/calc.exe")).toThrow();
  });
});
