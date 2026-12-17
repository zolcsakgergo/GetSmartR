// Intent: the hosting plan's header list, with X-Robots-Tag noindex until go-live "switched by one setting".
import { describe, expect, it } from "vitest";
import { isLive, META_CSP, renderHeaders } from "../headers.ts";

describe("renderHeaders", () => {
  it("sends the security headers and tells search engines to stay away before go-live", () => {
    expect(renderHeaders(false)).toBe(
      [
        "/*",
        "  Content-Security-Policy: default-src 'self'; connect-src 'self'; frame-ancestors 'none'",
        "  Referrer-Policy: no-referrer",
        "  X-Content-Type-Options: nosniff",
        "  Permissions-Policy: camera=(), microphone=(), geolocation=()",
        "  X-Robots-Tag: noindex",
        "",
      ].join("\n"),
    );
  });

  it("drops only X-Robots-Tag once live", () => {
    const before = renderHeaders(false).split("\n");
    expect(renderHeaders(true).split("\n")).toEqual(
      before.filter((l) => !l.includes("X-Robots-Tag")),
    );
  });

  it("goes live on one build setting and on nothing else", () => {
    expect(isLive({})).toBe(false);
    expect(isLive({ GETSMARTR_GO_LIVE: "0" })).toBe(false);
    expect(isLive({ GETSMARTR_GO_LIVE: "true" })).toBe(false);
    expect(isLive({ GETSMARTR_GO_LIVE: "1" })).toBe(true);
  });

  it("gives the page's meta tag the same policy minus frame-ancestors, which meta tags ignore", () => {
    expect(META_CSP).toBe("default-src 'self'; connect-src 'self'");
  });
});
