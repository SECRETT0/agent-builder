import { describe, it, expect } from "vitest";
import { isLocalRequest } from "@/lib/local-request";

const h = (o: Record<string, string>) => new Headers(o);

describe("isLocalRequest", () => {
  it("accepts_same_origin_requests_to_a_loopback_host", () => {
    expect(isLocalRequest(h({ host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" }))).toBe(true);
    expect(isLocalRequest(h({ host: "localhost:3000" }))).toBe(true);
    expect(isLocalRequest(h({ host: "[::1]:3000", origin: "http://[::1]:3000" }))).toBe(true);
  });
  it("rejects_a_non_loopback_host_header_such_as_dns_rebinding", () => {
    expect(isLocalRequest(h({ host: "evil.example:3000" }))).toBe(false);
    expect(isLocalRequest(h({ host: "192.168.1.20:3000" }))).toBe(false);
  });
  it("rejects_cross_origin_requests_from_other_websites", () => {
    expect(isLocalRequest(h({ host: "localhost:3000", origin: "https://evil.example" }))).toBe(false);
    expect(isLocalRequest(h({ host: "localhost:3000", origin: "http://localhost:5173" }))).toBe(false);
  });
});
