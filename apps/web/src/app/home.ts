import { announce, dieIcon, esc, render, stickerHtml } from "./dom.ts";
import { loadHelp } from "./help-link.ts";
import { gameName, ui, word } from "./i18n.ts";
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

/** The arena this tab holds a child's seat in; one left on purpose does not count. */
export function heldSeat(ctx: Pick<Ctx, "memory">): string | undefined {
  const [code, token, left] = ctx.memory.get("rejoinToken")?.split(".") ?? [];
  return token && !left ? code : undefined;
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
  let card = chosen.get(ctx) ?? "sprint";
  let request = 0;
  let failed: "" | "loadFailed" | "err.unreachable" = "";
  let asking = false;
  function select(id: PickerGame, swiped = false) {
    card = id;
    chosen.set(ctx, id);
    if (!swiped) draw();
    ctx.announce(`${gameName(id)}, ${position("solo", id)}`);
  }
  /** The child's seat and the teacher's room this tab can still go back to, by code, read afresh each time. */
  function held() {
    const hosting = (ctx.memory.get("hostSnapshot") as { code?: string } | undefined)?.code;
    return { seat: heldSeat(ctx), hosting };
  }

  function draw(): void {
    const me = ctx.me();
    const narrow = phone();
    // A phone held sideways has no room under the games: the class code goes on top there too.
    const low = narrow || matchMedia("(max-height: 500px)").matches;
    const join = `<button class="btn joinbar" type="button" data-act="join">${esc(ui("haveCode"))}<b>${esc(ui("joinShort"))}</b></button>`;
    // The tab still holds a seat or a room of its own: after a reload or the logo, say so and offer the way back.
    const { seat, hosting } = held();
    const back = (act: string, code: string | undefined) =>
      code
        ? `<button class="btn primary big resume" type="button" data-act="${act}" data-fid="resume-${act}">${esc(word("Back to arena", "Vissza az arénába:"))} <b>${esc(code)}</b></button>`
        : "";
    const resume = back("rehost", hosting) + back("back", seat);
    const title = `<h1>${esc(ui("chooseGame"))}</h1>`;
    const greeting = narrow
      ? `<div class="greet">${stickerHtml(me.avatar, avatarSeat(me.avatar))}<div class="grow"><small>${esc(ui("hi", { name: me.nickname }))}</small>${title}</div><button class="btn" type="button" data-act="games" data-fid="games" aria-label="${esc(ui("allGames"))}">${esc(ui("all"))}</button></div>`
      : title;
    const note = asking
      ? `<div class="panel stack"><div>${esc(ui(forgetQuestion()))}</div><div class="row"><button class="btn" type="button" data-act="forgetYes">${esc(ui("forget"))}</button><button class="btn" type="button" data-act="forgetNo" data-fid="forget">${esc(ui("cancelGame"))}</button></div></div>`
      : `<p class="note">${esc(ui("privacy"))} <button class="link" type="button" data-act="forget" data-fid="forget">${esc(ui("forget"))}</button></p>`;
    render(
      ctx.root,
      `<div class="home">${resume}${low ? join : ""}<section class="play-first">${greeting}${failed ? `<p class="alert" role="alert">${esc(ui(failed))}</p>` : ""}${picker("solo", card, false, ctx)}</section><section class="actions stack" aria-label="${esc(ui("app.name"))}">${meCard(ctx, "section", `<small>${esc(stampCount(ctx))}</small>`)}${low ? "" : join}
<button class="btn brand big" type="button" data-act="host">${esc(ui("host"))}</button>
<button class="btn wide helpbtn" type="button" data-act="help" data-fid="help"><span class="q" aria-hidden="true">?</span>${esc(ui("help"))}</button>
${note}</section>${narrow ? sheet(ctx) : ""}</div>`,
    );
    followDeck(ctx.root, card, select);
  }
  function launch(load: () => Promise<ScreenFactory>): void {
    const latest = ++request;
    if (failed) {
      failed = "";
      draw();
    }
    void load().then(
      (screen) => {
        if (latest === request) ctx.go(screen);
      },
      () => {
        if (latest !== request) return;
        failed = "loadFailed";
        draw();
      },
    );
  }
  const forgetQuestion = () => (ctx.memory.get("hostSnapshot") ? "forgetArena" : "forgetAsk");
  /** An arena this tab hosts is closed first: wiping the tab drops the only way back to it, with the class inside. */
  function forget(): void {
    const latest = ++request;
    const closed = ctx.memory.get("hostSnapshot")
      ? import("./host.ts").then((m) => m.closeArena(ctx))
      : Promise.resolve();
    void closed.then(
      () => {
        if (latest !== request) return;
        ctx.memory.forgetMe();
        ctx.rerollMe();
        chosen.delete(ctx);
        card = "sprint";
        asking = false;
        failed = "";
        draw();
        announce(ui("forgot"));
      },
      () => {
        if (latest !== request) return;
        failed = "err.unreachable";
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
      // A return refused after Home was drawn takes its record with it: the button goes, and nothing else opens.
      else if ((name === "back" && !held().seat) || (name === "rehost" && !held().hosting)) draw();
      else if (name === "back") {
        const code = held().seat;
        ctx.go((c) => joinScreen(c, undefined, code));
      } else if (name === "useGame")
        launch(() => import("./practice.ts").then((m) => (c) => m.practiceScreen(c, card)));
      else if (name === "host" || name === "rehost") {
        const code = name === "rehost" ? held().hosting : undefined;
        launch(() => import("./host.ts").then((m) => (c) => m.hostScreen(c, code)));
      } else if (name === "help") launch(() => loadHelp(homeScreen));
      else if (name === "forget" || name === "forgetNo") {
        // Cancel also drops a close still on its way.
        request++;
        asking = name === "forget";
        draw();
        if (asking) announce(ui(forgetQuestion()));
      } else if (name === "forgetYes") forget();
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
