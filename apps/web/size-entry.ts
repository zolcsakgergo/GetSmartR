// Core and rooms as the page uses them, with none of the screens or the harness: what `pnpm size` measures as the
// plan's "core plus rooms" budget. The list is every value the screens import from core (the screens' own code and
// the five table games are left out; the games count only as the chunks rooms loads). Add a name here when a screen
// starts importing another one, or the budget stops describing the page.
export {
  defaultCatalog,
  formatNumber,
  minigames,
  newLearner,
  parseAnswer,
  questionText,
  t,
  unlockedSkills,
  WARMUP_QUESTIONS,
  warmupPool,
} from "@getsmartr/core";
export * from "@getsmartr/rooms";
