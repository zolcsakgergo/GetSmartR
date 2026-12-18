import helpEn from "@getsmartr/content/help/en.json";
import helpHu from "@getsmartr/content/help/hu.json";
import { defaultCatalog } from "@getsmartr/core";
import { describe, expect, it } from "vitest";
import { mathsPaths } from "../src/app/help-paths.ts";

/** Every string in a catalog, keyed by its path, so the two languages can be compared entry by entry. */
function entries(node: unknown, at = ""): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof node === "string") out.set(at, node);
  else if (node && typeof node === "object")
    for (const [k, v] of Object.entries(node))
      for (const [p, s] of entries(v, at ? `${at}.${k}` : k)) out.set(p, s);
  return out;
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("How to play texts", () => {
  // Intent: the help page speaks English and Hungarian, as the other screens do.
  const en = entries(helpEn);
  const hu = entries(helpHu);

  it("have the same entries in English and Hungarian, none empty", () => {
    expect([...hu.keys()].sort()).toEqual([...en.keys()].sort());
    for (const text of [...en.values(), ...hu.values()]) expect(text.trim()).not.toBe("");
  });

  it("leave the same numbers to fill in each language", () => {
    for (const [path, text] of en)
      expect([path, placeholders(hu.get(path) ?? "")]).toEqual([path, placeholders(text)]);
  });
});

describe("maths paths", () => {
  // Intent: the help shows the scope of the maths, every skill the games can ask, in the order they open.
  const { paths, alone } = mathsPaths(defaultCatalog.skills);

  it("show every catalog skill exactly once", () => {
    const shown = [...paths.flat(), ...alone].map((s) => s.id).sort();
    expect(shown).toEqual(defaultCatalog.skills.map((s) => s.id).sort());
  });

  it("follow each skill with one that it opens, and keep lone skills apart from paths", () => {
    for (const path of paths) {
      // A one-skill path is one opened by another path's middle or by two skills; the screen says which.
      if (path.length === 1) expect(path[0]?.prerequisites).not.toEqual([]);
      for (let i = 1; i < path.length; i++)
        expect(path[i]?.prerequisites).toContain(path[i - 1]?.id);
    }
    for (const skill of alone) expect(skill.prerequisites).toEqual([]);
  });
});
