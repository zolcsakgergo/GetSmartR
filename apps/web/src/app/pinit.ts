import {
  actPinIt,
  defaultCatalog,
  formatNumber,
  initPinIt,
  type Learner,
  newLearner,
  PIN_LINES,
  PIN_STEPS,
  PIN_THROWS,
  type PinItView,
  type PinTarget,
  pickLevel,
  pinItView,
  pinLevel,
  ratingOf,
  unlockedSkills,
} from "@getsmartr/core";
import { randomToken } from "@getsmartr/rooms";
import { esc, render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { addStrings, lang, ui } from "./i18n.ts";
import { finished } from "./picker.ts";
import { againHtml } from "./results.ts";
import type { Ctx, Screen } from "./screen.ts";

// The words only this screen uses travel with it, so the page's first load stays under its limit.
addStrings(
  {
    pinAsk: "Where is {n}?",
    pinGo: "Pin it",
    pinRound: "Pin {n} of {total}",
    pinSlider: "Move the pin along the number line",
    pinLast: "{target} was here. You earned {n} of 3 stars.",
    pinDone: "All {total} pins placed: {n} star{s}.",
    pinWait: "Waiting for the first number…",
    pinLine: "Number line from {min} to {max}",
  },
  {
    pinAsk: "Hol van a(z) {n}?",
    pinGo: "Kitűzöm",
    pinRound: "{n}. kitűzés / {total}",
    pinSlider: "Told el a tűt a számegyenesen",
    pinLast: "A(z) {target} itt volt. Szereztél {n} csillagot a 3-ból.",
    pinDone: "Mind a(z) {total} tű a helyén: {n} csillag.",
    pinWait: "Várakozás az első számra…",
    pinLine: "Számegyenes {min} és {max} között",
  },
);

const label = (t: PinTarget): string => (t.d ? `${t.n}/${t.d}` : formatNumber(t.value, lang()));
const stars = (n: number): string => "★".repeat(n) + "☆".repeat(3 - n);

export interface PinHooks {
  pin(thousandths: number): void;
  announce(text: string): void;
}

/** The pin screen: one number line, a slider that moves the pin, and what the last pin earned. Solo and arena share it. */
export function mountPin(root: HTMLElement, hooks: PinHooks) {
  let shown = -1;
  let frame: PinItView | null = null;
  const onClick = (e: Event) => {
    if (!(e.target as Element).closest("[data-pin-go]") || !frame?.target) return;
    const range = root.querySelector<HTMLInputElement>("[data-range]");
    hooks.pin(Number(range?.value ?? 500));
  };
  root.addEventListener("click", onClick);

  function html(v: PinItView): string {
    const line = PIN_LINES[v.level] as { min: number; max: number };
    const num = (n: number) => formatNumber(n, lang());
    const at = (thousandths: number) =>
      `left:calc(var(--pin-half) + (100% - 2 * var(--pin-half)) * ${thousandths / PIN_STEPS})`;
    const ticks = Array.from(
      { length: 11 },
      (_, i) => `<i class="tk${i % 5 ? "" : " big"}" style="${at(i * 100)}"></i>`,
    ).join("");
    const names = [line.min, (line.min + line.max) / 2, line.max]
      .map((n, i) => `<b style="${at(i * 500)}">${num(n)}</b>`)
      .join("");
    const last = v.last;
    const mark = last
      ? `<i class="goal" style="${at(last.at)}"></i><i class="old" style="${at(last.pin)}"></i>`
      : "";
    const svg = `<div class="pinline" role="group" aria-label="${esc(ui("pinLine", { min: num(line.min), max: num(line.max) }))}">${ticks}${mark}<span aria-hidden="true">${names}</span><input type="range" data-range data-fid="pin-range" min="0" max="${PIN_STEPS}" step="5" value="500" aria-label="${esc(ui("pinSlider"))}"></div>`;
    const fb = last
      ? `<p class="fb ${last.stars ? "good" : "bad"}"><span aria-hidden="true">${stars(last.stars)}</span> <span>${esc(ui("pinLast", { target: label(last.target), n: last.stars }))}</span></p>`
      : `<p class="fb"></p>`;
    if (!v.target)
      return `<div class="pinit"><div class="panel center"><h2>${esc(ui("pinDone", { n: v.stars, total: PIN_THROWS }))}</h2>${fb}</div></div>`;
    return `<div class="pinit"><div class="chips"><span class="chip">${esc(ui("pinRound", { n: v.round + 1, total: PIN_THROWS }))}</span><span class="chip sun"><b data-bind="stars">${v.stars}</b> ★</span></div><div class="panel qcard"><h2 class="eq">${esc(ui("pinAsk", { n: label(v.target) }))}</h2>${svg}<button class="btn primary big" type="button" data-pin-go data-fid="pin-go">${esc(ui("pinGo"))}</button></div>${fb}</div>`;
  }

  return {
    sync(v: PinItView | null): void {
      frame = v;
      if (!v) {
        render(root, `<div class="panel center"><p>${esc(ui("pinWait"))}</p></div>`);
        shown = -1;
        return;
      }
      if (v.round === shown) return;
      if (shown >= 0 && v.last)
        hooks.announce(ui("pinLast", { target: label(v.last.target), n: v.last.stars }));
      shown = v.round;
      render(root, html(v));
    },
    /** A language switch redraws the screen in place. */
    redraw(): void {
      // A pin moved but not yet thrown stays where the child put it.
      const at = root.querySelector<HTMLInputElement>("[data-range]")?.value;
      shown = -1;
      this.sync(frame);
      const range = root.querySelector<HTMLInputElement>("[data-range]");
      if (range && at) range.value = at;
    },
    destroy(): void {
      root.removeEventListener("click", onClick);
    },
  };
}

/** Solo Pin It: ten pins on the line that fits the kid's own levels, then the stars. */
export function pinSoloScreen(ctx: Ctx): Screen {
  const learner = (ctx.memory.get("learner") as Learner | undefined) ?? newLearner();
  const ids = unlockedSkills(learner, defaultCatalog).map((s) => s.id);
  let state = start();
  let pinView: ReturnType<typeof mountPin> | null = null;

  function start() {
    return initPinIt({
      seed: randomToken(8),
      playerId: "solo",
      level: pinLevel(defaultCatalog, ids, (id) => {
        const skill = defaultCatalog.byId.get(id);
        return skill ? pickLevel(skill, ratingOf(learner, id).theta) : 0;
      }),
    });
  }

  function draw(): void {
    const v = pinItView(state);
    const back = ctx.root.querySelector("[data-act=home]");
    if (pinView && !v.done && back) {
      back.textContent = ui("back");
      pinView.redraw();
      return;
    }
    pinView?.destroy();
    pinView = null;
    if (v.done) {
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("results"))}</h1><div class="panel center"><p class="bigscore"><b>${v.stars}</b> <span>${esc(ui("unit.stars", { n: v.stars }))}</span></p><p>${esc(ui("pinDone", { n: v.stars, total: PIN_THROWS }))}</p></div>${finished(ctx, "pinit")}${againHtml()}</div>`,
      );
      ctx.announce(ui("pinDone", { n: v.stars, total: PIN_THROWS }));
      return;
    }
    render(
      ctx.root,
      `<div class="narrow stack"><div data-play></div><button class="btn" type="button" data-act="home">${esc(ui("back"))}</button></div>`,
    );
    pinView = mountPin(ctx.root.querySelector("[data-play]") as HTMLElement, {
      announce: ctx.announce,
      pin(p) {
        state = actPinIt(state, { kind: "pin", pin: p });
        if (pinItView(state).done) {
          scrollTo(0, 0);
          draw();
        } else pinView?.sync(pinItView(state));
      },
    });
    pinView.sync(v);
  }

  return {
    busy: () => !pinItView(state).done,
    render: draw,
    act(name) {
      if (name === "again") {
        state = start();
        scrollTo(0, 0);
        draw();
      } else if (name === "home") ctx.go(homeScreen);
    },
    solo: true,
    destroy: () => pinView?.destroy(),
  };
}
