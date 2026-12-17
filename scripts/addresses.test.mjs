// Intent: "a step in pnpm check that fails if built files name any address but our own" (hosting plan).
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { foreignAddresses } from "./addresses.mjs";

function built(files) {
  const dir = mkdtempSync(join(tmpdir(), "addresses-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

describe("foreignAddresses", () => {
  it("accepts a build whose files use only relative addresses", () => {
    const dir = built({
      "index.html": '<script type="module" src="/assets/index-abc.js"></script>',
      "assets/index-abc.js":
        "new WebSocket(location.origin.replace(/^http/, 'ws') + '/arena/room/X')",
    });
    expect(foreignAddresses(dir)).toEqual([]);
  });

  it("names every absolute address, wherever it hides", () => {
    const dir = built({
      "index.html": '<img src="//cdn.example.org/a.png">',
      "assets/app.js":
        'fetch("https://analytics.example.com/c"); new WebSocket("ws://localhost:8787/room")',
      "assets/app.css": "a{background:url(//fonts.example.net/f.woff2)}",
    });
    expect(
      foreignAddresses(dir)
        .map((f) => `${f.file} ${f.address}`)
        .sort(),
    ).toEqual([
      "assets/app.css //fonts.example.net/f.woff2",
      "assets/app.js https://analytics.example.com/c",
      "assets/app.js ws://localhost:8787/room",
      "index.html //cdn.example.org/a.png",
    ]);
  });
});
