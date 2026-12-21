import { announce, dieIcon, esc, render, stickerHtml } from "./dom.ts";
import { loadHelp } from "./help-link.ts";
import { ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { joinScreen } from "./join.ts";
import type { Ctx, Screen, ScreenFactory } from "./screen.ts";

/** Identity card shared by Home and Join: sticker, generated name and the reroll die. */
export function meCard(ctx: Ctx, tag = "section"): string {
  const me = ctx.me();
  return `<${tag} class="panel me" data-me><span class="me-art">${stickerHtml(me.avatar, avatarSeat(me.avatar), me.nickname)}</span><div class="grow"><small>${esc(ui("youAre"))}</small><strong class="name">${esc(me.nickname)}</strong></div><button class="btn die" type="button" data-act="reroll" data-fid="die" aria-label="${esc(ui("reroll"))}">${dieIcon}</button></${tag}>`;
}

/** Rerolls the name and redraws only the card, so focus stays on the die. */
export function rerollInto(ctx: Ctx, root: HTMLElement): void {
  const me = ctx.rerollMe();
  const card = root.querySelector<HTMLElement>("[data-me]");
  if (card) {
    const holder = document.createElement("div");
    holder.innerHTML = meCard(ctx, card.tagName.toLowerCase());
    const fresh = holder.firstElementChild as HTMLElement;
    card.replaceWith(fresh);
    fresh.querySelector<HTMLElement>("[data-fid=die]")?.focus();
  }
  announce(ui("rerolled", { name: me.nickname }));
}

export function homeScreen(ctx: Ctx): Screen {
  let request = 0;
  let failed = false;
  const draw = () =>
    render(
      ctx.root,
      `<div class="home"><section class="panel hero tilt"><h1>${esc(ui("tagline"))}</h1><p>${esc(ui("heroSub"))}</p><span class="sym s1" aria-hidden="true">×</span><span class="sym s2" aria-hidden="true">+</span><span class="sym s3" aria-hidden="true">÷</span></section>
<section class="actions stack" aria-label="${esc(ui("app.name"))}">${meCard(ctx)}
<button class="btn primary big" type="button" data-act="join">${esc(ui("join"))}</button>
<button class="btn big" type="button" data-act="practise">${esc(ui("practise"))}</button>
<button class="btn brand big" type="button" data-act="host">${esc(ui("host"))}</button>
<button class="btn wide helpbtn" type="button" data-act="help" data-fid="help"><span class="q" aria-hidden="true">?</span>${esc(ui("help"))}</button>
${failed ? `<p class="alert" role="alert">${esc(ui("loadFailed"))}</p>` : ""}<p class="note">${esc(ui("privacy"))} <button class="link" type="button" data-act="forget">${esc(ui("forget"))}</button></p></section></div>`,
    );
  function launch(load: () => Promise<ScreenFactory>): void {
    const latest = ++request;
    if (failed) {
      failed = false;
      draw();
    }
    void load().then(
      (screen) => {
        if (latest === request) ctx.go(screen);
      },
      () => {
        if (latest !== request) return;
        failed = true;
        draw();
      },
    );
  }
  return {
    render: draw,
    act(name) {
      if (name === "reroll") rerollInto(ctx, ctx.root);
      else if (name === "join") ctx.go((c) => joinScreen(c));
      else if (name === "practise")
        launch(() => import("./practice.ts").then((m) => m.practiceScreen));
      else if (name === "host") launch(() => import("./host.ts").then((m) => m.hostScreen));
      else if (name === "help") launch(() => loadHelp(homeScreen));
      else if (name === "forget") {
        ctx.memory.forgetMe();
        ctx.rerollMe();
        draw();
        announce(ui("forgot"));
      }
    },
    destroy() {
      request++;
    },
  };
}
