import type { LegacyGameId } from "@getsmartr/core";
import type { RoundConfig } from "@getsmartr/rooms";

// Kept apart from host.ts, which loads only when someone opens the host screen, so How to play can quote these
// numbers without fetching the whole host screen.

/** Minutes a round of a game the host runs may last, and seconds a seat may take over one move. */
export const MINUTES = [5, 10, 15];
export const TURN_SECONDS = [30, 60, 90];
export const MAX_SKILLS = 8;
/** Each game's round in an arena; the help screen quotes these. */
export const CONFIG = {
  sprint: { durationMs: 60_000 },
  race: { durationMs: 180_000, target: 10 },
  survival: { durationMs: 300_000, lives: 3 },
  pinit: { durationMs: 300_000 },
  balance: { durationMs: 600_000 },
  pyramid: { durationMs: 240_000 },
  target: { durationMs: 300_000 },
  zoo: { durationMs: 300_000 },
  nap: { durationMs: 180_000 },
  gulp: { durationMs: 120_000 },
  reef: { durationMs: 240_000 },
  juggle: { durationMs: 120_000 },
  product4: { durationMs: 600_000 },
} satisfies Record<
  | LegacyGameId
  | "pinit"
  | "balance"
  | "pyramid"
  | "product4"
  | "target"
  | "zoo"
  | "nap"
  | "gulp"
  | "reef"
  | "juggle",
  Pick<RoundConfig, "durationMs" | "target" | "lives">
>;
