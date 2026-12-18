import { esc, render } from "./dom.ts";
import { ui } from "./i18n.ts";
import type { Ctx, ScreenFactory } from "./screen.ts";

/**
 * Opens How to play. Its code, texts and drawings are a chunk of their own, fetched on this first press, which keeps
 * them out of the first page load. Back returns to `back`.
 */
export function openHelp(ctx: Ctx, back: ScreenFactory): void {
  import("./help.ts").then(
    ({ helpScreen }) => ctx.go((c) => helpScreen(c, back)),
    () =>
      ctx.go((c) => ({
        render: () =>
          render(
            c.root,
            `<div class="narrow stack"><p class="alert" role="alert">${esc(ui("helpFailed"))}</p><button class="btn primary big" type="button" data-act="back" data-fid="back">${esc(ui("back"))}</button></div>`,
          ),
        act: (name) => {
          if (name === "back") c.go(back);
        },
        destroy() {},
      })),
  );
}
