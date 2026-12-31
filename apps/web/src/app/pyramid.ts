import {
  actPyramid,
  defaultCatalog,
  getSkill,
  initPyramid,
  type Learner,
  newLearner,
  type PyramidAction,
  type PyramidState,
  pickLevel,
  pyramidView,
  ratingOf,
  unlockedSkills,
} from "@getsmartr/core";
import { randomToken } from "@getsmartr/rooms";
import { esc, render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { addStrings, lang, ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { finished } from "./picker.ts";
import { againHtml, resultsHtml } from "./results.ts";
import type { Ctx, Screen } from "./screen.ts";

// The words only this screen uses travel with it, so the page's first load stays under its limit.
addStrings(
  {
    pyramidTower: "Tower {n} of {of}",
    pyramidHelp: "Each brick is the two bricks under it added together.",
    pyramidCheck: "Check",
    pyramidDone: "All towers done! Waiting for the others.",
    pyramidBrick: "Row {row}, brick {col}",
  },
  {
    pyramidTower: "{n}. torony / {of}",
    pyramidHelp: "Minden tégla az alatta lévő két tégla összege.",
    pyramidCheck: "Ellenőrzés",
    pyramidDone: "Kész az összes torony! Várjuk a többieket.",
    pyramidBrick: "{row}. sor, {col}. tégla",
  },
);

export type PyramidFacts = ReturnType<typeof pyramidView>;

/**
 * The tower for a solo run and for a Brain Arena seat: bricks from the top down, a number box where a brick is hidden.
 * It draws only what `sync` is given, so the same board shows a solo state and the view a host sent.
 */
export function pyramidBoard(el: HTMLElement, send: (action: PyramidAction) => void) {
  let drawn = "";
  const submit = () => {
    for (const box of el.querySelectorAll<HTMLInputElement>("input[data-r]")) {
      if (box.value.trim() === "" || !/^-?\d+$/.test(box.value.trim())) continue;
      send({
        kind: "fill",
        row: Number(box.dataset.r),
        col: Number(box.dataset.c),
        value: Number(box.value),
      });
      box.select();
    }
  };
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.target as HTMLElement).matches("input[data-r]")) submit();
  });
  el.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("[data-check]")) submit();
  });
  return {
    sync(v: PyramidFacts): void {
      const tower = `|${JSON.stringify(v)}`;
      const key = `${lang()}${tower}`;
      if (key === drawn) return;
      // The same tower in another language keeps what stands in its boxes.
      const typed = drawn.endsWith(tower)
        ? [...el.querySelectorAll("input")].map((box) => box.value)
        : [];
      drawn = key;
      if (v.over) {
        render(el, `<p class="lead" role="status">${esc(ui("pyramidDone"))}</p>`);
        return;
      }
      const bricks = v.rows
        .map((row, r) => ({ row, r }))
        .reverse()
        .map(
          ({ row, r }) =>
            `<div class="pyr-row">${row
              .map((n, c) =>
                n === null
                  ? `<label class="brick open"><span class="sr">${esc(ui("pyramidBrick", { row: r + 1, col: c + 1 }))}</span><input data-r="${r}" data-c="${c}" data-fid="b${r}-${c}" inputmode="numeric" autocomplete="off" placeholder="${r === 0 && v.x === c ? "x" : "?"}"></label>`
                  : `<span class="brick">${n}</span>`,
              )
              .join("")}</div>`,
        )
        .join("");
      render(
        el,
        `<div class="narrow stack center"><h2>${esc(ui("pyramidTower", { n: v.n, of: v.of }))}</h2><p class="note">${esc(ui("pyramidHelp"))}</p><div class="pyr">${bricks}</div><button class="btn primary big" type="button" data-check data-fid="check">${esc(ui("pyramidCheck"))}</button></div>`,
      );
      for (const [i, box] of el.querySelectorAll("input").entries()) box.value = typed[i] ?? "";
      el.querySelector<HTMLInputElement>("input[data-r]")?.focus();
    },
  };
}

/** The difficulty tier (0 to 4) of a solo kid: the mean level their rating picks over the skills they have unlocked. */
function soloTier(learner: Learner): number {
  const skills = unlockedSkills(learner, defaultCatalog);
  const mean = skills.length
    ? skills.reduce(
        (n, s) => n + pickLevel(getSkill(defaultCatalog, s.id), ratingOf(learner, s.id).theta),
        0,
      ) / skills.length
    : 0;
  return Math.max(0, Math.min(4, Math.round(mean)));
}

/** Solo Number Pyramid: five towers at the kid's own level, a point for every right brick. */
export function pyramidScreen(ctx: Ctx): Screen {
  const learner = (ctx.memory.get("learner") as Learner | undefined) ?? newLearner();
  let state: PyramidState = initPyramid(randomToken(8), soloTier(learner));
  let board: ReturnType<typeof pyramidBoard> | null = null;

  const fill = (a: PyramidAction) => {
    state = actPyramid(state, a);
    if (pyramidView(state).over) scrollTo(0, 0);
    draw();
  };

  function draw(): void {
    const me = ctx.me();
    const v = pyramidView(state);
    if (!v.over) {
      if (!board || !ctx.root.querySelector("[data-pyr]")) {
        render(ctx.root, `<div data-pyr></div>`);
        board = pyramidBoard(ctx.root.querySelector("[data-pyr]") as HTMLElement, fill);
      }
      board.sync(v);
      return;
    }
    board = null;
    render(
      ctx.root,
      `<div class="narrow stack"><h1>${esc(ui("results"))}</h1>${resultsHtml({
        name: me.nickname,
        avatar: me.avatar,
        seat: avatarSeat(me.avatar),
        score: state.right,
        right: state.right,
        wrong: state.wrong,
        bestStreak: 0,
        fastestRightMs: null,
      })}${finished(ctx, "pyramid")}${againHtml()}</div>`,
    );
  }

  return {
    busy: () => !pyramidView(state).over,
    render: draw,
    act(name) {
      if (name === "again") {
        state = initPyramid(randomToken(8), soloTier(learner));
        scrollTo(0, 0);
        draw();
      } else if (name === "home") ctx.go(homeScreen);
    },
    solo: true,
    destroy() {},
  };
}
