/**
 * The response headers of the deployed pages, written to `dist/_headers` at build time (Cloudflare reads that
 * file for static assets). One source: the page's own Content-Security-Policy meta tag uses the same policy.
 * The page and the relay share one origin, so `'self'` is the only address the page may talk to. Inline styles are
 * allowed because the screens set a bar's width and a sticker's colour at run time; scripts stay limited to the
 * page's own files and, by its hash, the few lines in index.html that run before any of them arrives.
 */
export const CSP =
  "default-src 'self'; script-src 'self' 'sha256-hl6RlgHBLKYkk2rGUoZJyZvuOkIqKwD61/4eVrT8IsA='; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'";

/** Browsers ignore `frame-ancestors` in a meta tag and log a warning, so the tag carries the rest. */
export const META_CSP = CSP.replace("; frame-ancestors 'none'", "");

/**
 * Until go-live every page tells search engines not to list it. The single setting that lifts this is the
 * build variable GETSMARTR_GO_LIVE=1; see docs/deploying.md.
 */
export function isLive(env: Record<string, string | undefined>): boolean {
  return env.GETSMARTR_GO_LIVE === "1";
}

export function renderHeaders(live: boolean): string {
  const lines = [
    `Content-Security-Policy: ${CSP}`,
    "Referrer-Policy: no-referrer",
    "X-Content-Type-Options: nosniff",
    "Permissions-Policy: camera=(), microphone=(), geolocation=()",
  ];
  if (!live) lines.push("X-Robots-Tag: noindex");
  // A file under /assets is named by its content, so a browser may keep it; every other file is asked about again.
  return `/*\n${lines.map((l) => `  ${l}`).join("\n")}\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`;
}
