import { type GameDriver, type HostedGameId, loadGame } from "@getsmartr/rooms";

/**
 * Loads a sea game's driver for a game played alone. `ready` runs once it is in and `fail` if it does not load, each
 * only while the screen is still open: a child who has left it must not be taken back to it.
 */
export function loadSolo(
  id: HostedGameId,
  open: () => boolean,
  ready: (game: GameDriver) => void,
  fail: () => void,
): void {
  void loadGame(id)
    .then((game) => {
      if (open()) ready(game);
    })
    .catch(() => {
      if (open()) fail();
    });
}
