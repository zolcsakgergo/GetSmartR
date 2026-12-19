import type { SkillSpec } from "@getsmartr/core";

/**
 * The catalog as paths: a path follows each skill to the one that opens after it alone; a skill opened by another
 * path's middle, or by two skills, starts a path of its own. Skills that need nothing and open nothing stand alone.
 */
export function mathsPaths(skills: readonly SkillSpec[]): {
  paths: SkillSpec[][];
  alone: SkillSpec[];
} {
  const placed = new Set<string>();
  const walk = (start: SkillSpec): SkillSpec[] => {
    const path = [start];
    placed.add(start.id);
    for (let at = start; ; ) {
      const next = skills.find(
        (s) => !placed.has(s.id) && s.prerequisites.length === 1 && s.prerequisites[0] === at.id,
      );
      if (!next) return path;
      path.push(next);
      placed.add(next.id);
      at = next;
    }
  };
  const all: SkillSpec[][] = [];
  for (const s of skills) if (s.prerequisites.length === 0 && !placed.has(s.id)) all.push(walk(s));
  for (const s of skills) if (!placed.has(s.id)) all.push(walk(s));
  const lone = (p: SkillSpec[]) => p.length === 1 && (p[0] as SkillSpec).prerequisites.length === 0;
  return {
    paths: all.filter((p) => !lone(p)),
    alone: all.filter(lone).map((p) => p[0] as SkillSpec),
  };
}
