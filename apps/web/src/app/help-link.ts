import type { Ctx, ScreenFactory } from "./screen.ts";

/**
 * Opens How to play. Its code, texts and drawings are a chunk of their own, fetched on this first press, which keeps
 * them out of the first page load. Back returns to `back`.
 */
export const openHelp = (ctx: Ctx, back: ScreenFactory): void =>
  void import("./help.ts").then((m) => ctx.go((c) => m.helpScreen(c, back)));
