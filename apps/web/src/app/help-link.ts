import type { PickerGame } from "./picker.ts";
import type { Ctx, ScreenFactory } from "./screen.ts";

/**
 * Opens How to play. Guide text loads only when requested; its illustrations are shared with the picker. Back returns to `back`.
 */
export const openHelp = (ctx: Ctx, back: ScreenFactory, selected?: PickerGame): void =>
  void import("./help.ts").then((m) => ctx.go((c) => m.helpScreen(c, back, selected)));
