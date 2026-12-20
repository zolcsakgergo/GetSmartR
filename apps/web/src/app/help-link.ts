import type { PickerGame } from "./picker.ts";
import type { ScreenFactory } from "./screen.ts";

/**
 * Opens How to play. Guide text loads only when requested; its illustrations are shared with the picker. Back returns to `back`.
 */
export const loadHelp = async (
  back: ScreenFactory,
  selected?: PickerGame,
): Promise<ScreenFactory> => {
  const { helpScreen } = await import("./help.ts");
  return (ctx) => helpScreen(ctx, back, selected);
};
