import { describe, expect, it } from "vitest";
import { isLive, META_CSP, renderHeaders } from "../headers.ts";

// What every page must send, typed here and not derived from renderHeaders, before and after go-live.
const ALWAYS = [
  "Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
  "Referrer-Policy: no-referrer",
  "X-Content-Type-Options: nosniff",
  "Permissions-Policy: camera=(), microphone=(), geolocation=()",
];
const lines = (text: string) => text.split("\n").filter((l) => l.startsWith("  "));

describe("renderHeaders", () => {
  it("sends the security headers and tells search engines to stay away before go-live", () => {
    expect(renderHeaders(false)).toMatch(/^\/\*\n/);
    expect(lines(renderHeaders(false))).toEqual(
      [...ALWAYS, "X-Robots-Tag: noindex"].map((l) => `  ${l}`),
    );
  });

  it("keeps every security header and sends no robots header once live", () => {
    expect(lines(renderHeaders(true))).toEqual(ALWAYS.map((l) => `  ${l}`));
    expect(renderHeaders(true)).not.toMatch(/robots/i);
  });

  it("goes live on one build setting and on nothing else", () => {
    expect(isLive({})).toBe(false);
    expect(isLive({ GETSMARTR_GO_LIVE: "0" })).toBe(false);
    expect(isLive({ GETSMARTR_GO_LIVE: "true" })).toBe(false);
    expect(isLive({ GETSMARTR_GO_LIVE: "1" })).toBe(true);
  });

  it("gives the page's meta tag the same policy minus frame-ancestors, which meta tags ignore", () => {
    expect(META_CSP).toBe(
      "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'",
    );
  });
});
