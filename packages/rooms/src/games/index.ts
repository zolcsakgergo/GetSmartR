import { HOSTED_GAME_IDS } from "../protocol.ts";
import type { GameDriver } from "./driver.ts";

export type {
  GameDriver,
  GulpFish,
  HostedInit,
  SeatInfo,
  SeatResult,
  SumSource,
} from "./driver.ts";
export { GULP, gulpX, ZOO_COURSE, ZOO_LONG_COURSE, zooStarGoal } from "./driver.ts";
export { loadDeck } from "./printed.ts";

export type HostedGameId = (typeof HOSTED_GAME_IDS)[number];

export const isHosted = (id: string): id is HostedGameId =>
  (HOSTED_GAME_IDS as readonly string[]).includes(id);

const TABLES: Partial<Record<HostedGameId, { min: number; max: number }>> = {
  conquest: { min: 2, max: 5 },
  tricks: { min: 2, max: 4 },
  product4: { min: 2, max: 2 },
  tug: { min: 2, max: 2 },
};
/** How many kids sit at one table of a hosted game, known without loading the game; the other games seat one kid. */
export const TABLE_SIZES = (id: HostedGameId): { min: number; max: number } =>
  TABLES[id] ?? { min: 1, max: 1 };

/** Each game is its own chunk: the build splits at these dynamic imports. */
const loaders: Record<HostedGameId, () => Promise<{ driver: GameDriver }>> = {
  fortune: () => import("./fortune.ts"),
  archipelago: () => import("./archipelago.ts"),
  detectives: () => import("./detectives.ts"),
  conquest: () => import("./conquest.ts"),
  tricks: () => import("./tricks.ts"),
  bingo: () => import("./bingo.ts"),
  pinit: () => import("./pinit.ts"),
  balance: () => import("./balance.ts"),
  zoo: () => import("./zoo.ts"),
  nap: () => import("./nap.ts"),
  gulp: () => import("./gulp.ts"),
  reef: () => import("./reef.ts"),
  juggle: () => import("./juggle.ts"),
  pyramid: () => import("./pyramid.ts"),
  product4: () => import("./product4.ts"),
  tug: () => import("./tug.ts"),
  target: () => import("./target.ts"),
};

export async function loadGame(id: HostedGameId): Promise<GameDriver> {
  return (await loaders[id]()).driver;
}
