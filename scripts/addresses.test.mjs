import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { foreignAddresses } from "./addresses.mjs";

const made = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function built(files) {
  const dir = mkdtempSync(join(tmpdir(), "addresses-"));
  made.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

const found = (files) =>
  foreignAddresses(built(files))
    .map((f) => `${f.file} ${f.address}`)
    .sort();

describe("foreignAddresses", () => {
  it("accepts a build whose files use only relative addresses", () => {
    expect(
      found({
        "index.html": '<script type="module" src="/assets/index-abc.js"></script><a href="./x">',
        "assets/index-abc.js":
          "new WebSocket(location.origin.replace(/^http/, 'ws') + '/arena/room/X'); const a = x + '//' + y; // note",
        "assets/app.css": "a{background:url(/img/a.png)}",
      }),
    ).toEqual([]);
  });

  it("names every absolute address, wherever it hides", () => {
    expect(
      found({
        "index.html":
          '<img src="//cdn.example.org/a.png"><script src=//cdn.example.org/b.js></script>',
        "assets/app.js":
          'fetch("https://analytics.example.com/c"); new WebSocket("ws://localhost:8787/room"); fetch("HTTPS://CDN.EXAMPLE/a")',
        "assets/other.js": "import(`//cdn.example.net/m.js`); const r = '//localhost:8787/arena';",
        "assets/spaced.html":
          '<img src= //cdn.example.org/s.png><img srcset="/small 1x, //cdn.example.org/large 2x"><style>a{background:url( //fonts.example.net/p.png )}</style>',
        "assets/app.css": "a{background:url(//fonts.example.net/f.woff2)}",
      }),
    ).toEqual([
      "assets/app.css //fonts.example.net/f.woff2",
      "assets/app.js HTTPS://CDN.EXAMPLE/a",
      "assets/app.js https://analytics.example.com/c",
      "assets/app.js ws://localhost:8787/room",
      "assets/other.js //cdn.example.net/m.js",
      "assets/other.js //localhost:8787/arena",
      "assets/spaced.html //cdn.example.org/large",
      "assets/spaced.html //cdn.example.org/s.png",
      "assets/spaced.html //fonts.example.net/p.png",
      "index.html //cdn.example.org/a.png",
      "index.html //cdn.example.org/b.js",
    ]);
  });

  it("reports forward-slash file names, subfolders included", () => {
    expect(found({ "fonts/andika-OFL.txt": "http://scripts.sil.org/OFL" })).toEqual([]);
    expect(found({ "sub/deep/a.js": 'f("https://x.example/")' })).toEqual([
      "sub/deep/a.js https://x.example/",
    ]);
  });

  it("lets the font licence texts keep their existing reference links and nothing else", () => {
    const licence = "see http://scripts.sil.org/OFL and http://www.sil.org/";
    expect(found({ "fonts/andika-OFL.txt": licence })).toEqual([]);
    expect(found({ "fonts/andika-OFL.txt": `${licence} http://tracker.example/x` })).toEqual([
      "fonts/andika-OFL.txt http://tracker.example/x",
    ]);
    expect(found({ "assets/app.js": licence })).toHaveLength(2);
  });
});
