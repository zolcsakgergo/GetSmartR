// Core and rooms as the page uses them, with none of the screens or the harness: what `pnpm size` measures as the
// plan's "core plus rooms" budget. The table games are not named here, so they count only as the chunks rooms loads.
export { defaultCatalog, minigames, warmupPool } from "@getsmartr/core";
export * from "@getsmartr/rooms";
