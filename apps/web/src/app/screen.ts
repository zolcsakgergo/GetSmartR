import type { Locale } from "@getsmartr/core";
import type { BrowserMemory } from "@getsmartr/memory";
import type { Me } from "./identity.ts";

export interface Ctx {
  memory: BrowserMemory;
  root: HTMLElement;
  go(next: ScreenFactory): void;
  announce(text: string): void;
  me(): Me;
  rerollMe(): Me;
  /** The kid's own generated name in the current language. */
  lang(): Locale;
}

export interface Screen {
  /** True while a name is fixed by a room, so switching language keeps it. */
  keepsIdentity?: boolean;
  /** True while a round runs here that leaving would drop or leave behind, so the page asks first. */
  busy?(): boolean;
  /** A game played alone: the header then holds its way out, where no game's own layout can push it off the screen. */
  solo?: boolean;
  /** Draws the screen. Called once on arrival and again when the language changes. */
  render(): void;
  act?(name: string, el: HTMLElement, ev: Event): void;
  keydown?(ev: KeyboardEvent): void;
  input?(ev: Event): void;
  /** Stops timers and listeners the screen started. Sessions in a room are left by the screen's own Leave action. */
  destroy(): void;
}

export type ScreenFactory = (ctx: Ctx) => Screen;
