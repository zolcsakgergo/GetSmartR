import skillsJson from "@getsmartr/content/skills.json" with { type: "json" };
import type { Catalog, LevelSpec, SkillSpec } from "./types.ts";

function fail(message: string): never {
  throw new Error(`Invalid skill catalog: ${message}`);
}

/** Validates raw catalog data (content/skills.json or a test fixture) and indexes it. */
export function parseCatalog(raw: unknown): Catalog {
  const root = raw as { version?: unknown; skills?: unknown };
  if (root?.version !== 1 || !Array.isArray(root.skills))
    fail("expected { version: 1, skills: [] }");
  const skills: SkillSpec[] = [];
  const byId = new Map<string, SkillSpec>();
  for (const entry of root.skills as Record<string, unknown>[]) {
    const id = entry.id;
    if (typeof id !== "string" || id === "") fail("a skill has no id");
    if (byId.has(id)) fail(`duplicate skill ${id}`);
    if (typeof entry.gen !== "string") fail(`${id} has no generator`);
    if (!Array.isArray(entry.levels) || entry.levels.length === 0) fail(`${id} has no levels`);
    const levels: LevelSpec[] = (entry.levels as Record<string, unknown>[]).map((l, i) => {
      if (typeof l.beta !== "number" || typeof l.limitMs !== "number" || l.limitMs <= 0) {
        fail(`${id} level ${i} needs beta and a positive limitMs`);
      }
      return {
        beta: l.beta,
        timeLimitMs: l.limitMs,
        params: (l.params ?? {}) as Record<string, unknown>,
      };
    });
    for (let i = 1; i < levels.length; i++) {
      if ((levels[i] as LevelSpec).beta <= (levels[i - 1] as LevelSpec).beta) {
        fail(`${id} levels must have rising beta`);
      }
    }
    const skill: SkillSpec = {
      id,
      gen: entry.gen,
      grades: (entry.grades as number[] | undefined) ?? [],
      prerequisites: (entry.prerequisites as string[] | undefined) ?? [],
      warmup: entry.warmup === true,
      levels,
    };
    skills.push(skill);
    byId.set(id, skill);
  }
  for (const skill of skills) {
    for (const pre of skill.prerequisites) {
      if (!byId.has(pre)) fail(`${skill.id} needs unknown skill ${pre}`);
    }
  }
  return { version: 1, skills, byId };
}

export const defaultCatalog: Catalog = parseCatalog(skillsJson);

export function getSkill(catalog: Catalog, skillId: string): SkillSpec {
  const skill = catalog.byId.get(skillId);
  if (!skill) throw new Error(`Unknown skill ${skillId}`);
  return skill;
}
