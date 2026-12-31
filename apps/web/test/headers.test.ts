import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CSP, isLive, META_CSP, renderHeaders } from "../headers.ts";

// What every page must send, typed here and not derived from renderHeaders, before and after go-live.
const ALWAYS = [
  "Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-nhlHiwa6S0btgLsA8w7KQYJOIE7ScLdcn5mD94teBs8='; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
  "Referrer-Policy: no-referrer",
  "X-Content-Type-Options: nosniff",
  "Permissions-Policy: camera=(), microphone=(), geolocation=()",
];
/** The headers of the block that covers every page. */
const lines = (text: string) =>
  (text.split("\n/assets/*\n")[0] as string).split("\n").filter((l) => l.startsWith("  "));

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

  // The approved loading plan: content-named files are kept, so a child who has them does not wait again.
  it("lets a browser keep the content-named files, and no other", () => {
    expect(renderHeaders(true)).toContain(
      "\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n",
    );
    expect(renderHeaders(true).match(/Cache-Control/g)).toHaveLength(1);
  });

  // The approved first shell runs a few lines of its own; a changed line must change the allowed hash with it.
  it("allows the first shell's own script and no other inline script", () => {
    const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
      (m) =>
        `'sha256-${createHash("sha256")
          .update(m[1] as string)
          .digest("base64")}'`,
    );
    expect(inline).toHaveLength(1);
    expect(CSP).toContain(`script-src 'self' ${inline[0]};`);
  });

  it("goes live on one build setting and on nothing else", () => {
    expect(isLive({})).toBe(false);
    expect(isLive({ GETSMARTR_GO_LIVE: "0" })).toBe(false);
    expect(isLive({ GETSMARTR_GO_LIVE: "true" })).toBe(false);
    expect(isLive({ GETSMARTR_GO_LIVE: "1" })).toBe(true);
  });

  it("gives the page's meta tag the same policy minus frame-ancestors, which meta tags ignore", () => {
    expect(META_CSP).toBe(
      "default-src 'self'; script-src 'self' 'sha256-nhlHiwa6S0btgLsA8w7KQYJOIE7ScLdcn5mD94teBs8='; style-src 'self' 'unsafe-inline'; connect-src 'self'",
    );
  });
});
