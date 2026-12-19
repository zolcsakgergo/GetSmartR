import type { HostedGameId } from "./index.ts";

/**
 * The printed decks are data, not code: each is fetched only when a host picks printed play for that game, and the
 * build keeps them out of the game chunks.
 */
const loaders: Record<
  Exclude<HostedGameId, "bingo" | "pinit" | "balance" | "pyramid">,
  () => Promise<{ default: unknown }>
> = {
  fortune: () => import("@getsmartr/content/decks/fortune.json", { with: { type: "json" } }),
  archipelago: () =>
    import("@getsmartr/content/decks/archipelago.json", { with: { type: "json" } }),
  detectives: () => import("@getsmartr/content/decks/detectives.json", { with: { type: "json" } }),
  conquest: () => import("@getsmartr/content/decks/conquest.json", { with: { type: "json" } }),
  tricks: () => import("@getsmartr/content/decks/tricks.json", { with: { type: "json" } }),
};

export async function loadDeck(id: HostedGameId): Promise<unknown> {
  // Bingo, Pin It, Balance Scales and Number Pyramid have no printed deck: their cards, targets, scales and towers are drawn from the room seed.
  return id === "bingo" || id === "pinit" || id === "balance" || id === "pyramid"
    ? undefined
    : (await loaders[id]()).default;
}
