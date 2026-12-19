import { HOSTED_GAME_IDS } from "../protocol.ts";
import type { GameDriver } from "./driver.ts";

export type { GameDriver, HostedInit, SeatInfo, SeatResult } from "./driver.ts";
export { loadDeck } from "./printed.ts";

export type HostedGameId = (typeof HOSTED_GAME_IDS)[number];

export const isHosted = (id: string): id is HostedGameId =>
  (HOSTED_GAME_IDS as readonly string[]).includes(id);

/** How many kids sit at one table of each hosted game, known without loading the game. */
export const TABLE_SIZES: Record<HostedGameId, { min: number; max: number }> = {
  fortune: { min: 1, max: 1 },
  archipelago: { min: 1, max: 1 },
  detectives: { min: 1, max: 1 },
  conquest: { min: 2, max: 5 },
  tricks: { min: 2, max: 4 },
  bingo: { min: 1, max: 1 },
  pinit: { min: 1, max: 1 },
  balance: { min: 1, max: 1 },
  pyramid: { min: 1, max: 1 },
  product4: { min: 2, max: 2 },
  tug: { min: 2, max: 2 },
  target: { min: 1, max: 1 },
};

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
  pyramid: () => import("./pyramid.ts"),
  product4: () => import("./product4.ts"),
  tug: () => import("./tug.ts"),
  target: () => import("./target.ts"),
};

export async function loadGame(id: HostedGameId): Promise<GameDriver> {
  return (await loaders[id]()).driver;
}
