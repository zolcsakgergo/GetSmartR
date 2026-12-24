import { announce, dieIcon, esc, render, stickerHtml } from "./dom.ts";
import { loadHelp } from "./help-link.ts";
import { gameName, ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { joinScreen } from "./join.ts";
import {
  catalog,
  chosen,
  firstOfKind,
  followDeck,
  type PickerGame,
  phone,
  picker,
  pickerKey,
  pickerStep,
  position,
  sheet,
  stampCount,
} from "./picker.ts";
import type { Ctx, Screen, ScreenFactory } from "./screen.ts";

/** Identity card shared by Home and Join: sticker, generated name and the reroll die. */
export function meCard(ctx: Ctx, tag = "section", more = ""): string {
  const me = ctx.me();
  return `<${tag} class="panel me" data-me><span class="me-art">${stickerHtml(me.avatar, avatarSeat(me.avatar), me.nickname)}</span><div class="grow"><small>${esc(ui("youAre"))}</small><strong class="name">${esc(me.nickname)}</strong>${more}</div><button class="btn die" type="button" data-act="reroll" data-fid="die" aria-label="${esc(ui("reroll"))}">${dieIcon}</button></${tag}>`;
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
  // A tab with nothing learnt is a new child, or one who asked to be forgotten.
  if (!ctx.memory.get("learner")) chosen.delete(ctx);
  let card = chosen.get(ctx) ?? "sprint";
  let request = 0;
  let failed = false;
  function select(id: PickerGame, swiped = false) {
    card = id;
    chosen.set(ctx, id);
    if (!swiped) draw();
    ctx.announce(`${gameName(id)}, ${position("solo", id)}`);
  }
  function draw(): void {
    const me = ctx.me();
    const narrow = phone();
    const join = `<button class="btn joinbar" type="button" data-act="join">${esc(ui("haveCode"))}<b>${esc(ui("joinShort"))}</b></button>`;
    const title = `<h1>${esc(ui("chooseGame"))}</h1>`;
    const greeting = narrow
      ? `<div class="greet">${stickerHtml(me.avatar, avatarSeat(me.avatar))}<div class="grow"><small>${esc(ui("hi", { name: me.nickname }))}</small>${title}</div><button class="btn" type="button" data-act="games" data-fid="games" aria-label="${esc(ui("allGames"))}">${esc(ui("all"))}</button></div>`
      : title;
    render(
      ctx.root,
      `<div class="home">${narrow ? join : ""}<section class="play-first">${greeting}${failed ? `<p class="alert" role="alert">${esc(ui("loadFailed"))}</p>` : ""}${picker("solo", card, false, ctx)}</section><section class="actions stack" aria-label="${esc(ui("app.name"))}">${meCard(ctx, "section", `<small>${esc(stampCount(ctx))}</small>`)}${narrow ? "" : join}
<button class="btn brand big" type="button" data-act="host">${esc(ui("host"))}</button>
<button class="btn wide helpbtn" type="button" data-act="help" data-fid="help"><span class="q" aria-hidden="true">?</span>${esc(ui("help"))}</button>
<p class="note">${esc(ui("privacy"))} <button class="link" type="button" data-act="forget">${esc(ui("forget"))}</button></p></section>${narrow ? sheet(ctx) : ""}</div>`,
    );
    followDeck(ctx.root, card, select);
  }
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
  const list = () => ctx.root.querySelector<HTMLDialogElement>("[data-games]");
  return {
    render: draw,
    act(name, el) {
      if (name === "previousGame" || name === "nextGame")
        select(pickerStep(catalog.solo, card, name));
      else if (name === "kind") select(firstOfKind(el.dataset.kind as string));
      else if (name === "games") list()?.showModal();
      else if (name === "closeGames") list()?.close();
      else if (name === "jump") {
        // Closed first, so focus is back on the button that opened the sheet when the redraw restores it.
        list()?.close();
        select(el.dataset.to as PickerGame);
      } else if (name === "reroll") {
        rerollInto(ctx, ctx.root);
        // The phone's greeting names the child too.
        draw();
      } else if (name === "join") ctx.go((c) => joinScreen(c));
      else if (name === "useGame")
        launch(() => import("./practice.ts").then((m) => (c) => m.practiceScreen(c, card)));
      else if (name === "host") launch(() => import("./host.ts").then((m) => m.hostScreen));
      else if (name === "help") launch(() => loadHelp(homeScreen));
      else if (name === "forget") {
        ctx.memory.forgetMe();
        ctx.rerollMe();
        chosen.delete(ctx);
        card = "sprint";
        draw();
        announce(ui("forgot"));
      }
    },
    input(ev) {
      const el = ev.target as HTMLSelectElement;
      if (el.matches("[data-pick]")) select(el.value as PickerGame);
    },
    keydown(ev) {
      const act = pickerKey(ev);
      if (act) select(pickerStep(catalog.solo, card, act));
    },
    destroy() {
      request++;
    },
  };
}
