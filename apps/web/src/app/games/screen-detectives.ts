import "./strings.ts";
import { esc } from "../dom.ts";
import { lang, ui } from "../i18n.ts";
import { fields, type GameUi, type HiddenQuestion, keysHtml, questionLine } from "../table.ts";

interface View {
  mission: number;
  attempts: number;
  completed: number;
  letters: string;
  phase: "question" | "host-check" | "done";
  step:
    | {
        kind: "question";
        colour: string;
        mission: number;
        questions?: HiddenQuestion[];
        card?: {
          title: Record<"en" | "hu", string>;
          story: Record<"en" | "hu", string>;
          sums: string[];
          sumsHu: string[];
        };
      }
    | { kind: "choose" }
    | { kind: "done" };
}

const DIGITS = ["7", "8", "9", "4", "5", "6", "1", "2", "3", "0"];
const CODE_LENGTH = 6;

export const screen: GameUi = {
  key: (v) => `${(v as View).mission}.${(v as View).phase}`,
  play(view, cx) {
    const v = view as View;
    const s = v.step;
    const head = `<p class="kind">${esc(ui("detectives.mission", { n: v.mission, total: 10 }))}</p>`;
    const letters = `<p class="letters" aria-label="${esc(ui("detectives.letters"))}">${esc(v.letters.padEnd(1, "·"))}</p>`;
    if (s.kind === "done")
      return `${head}${letters}<div class="panel center"><h2>${esc(ui("detectives.done"))}</h2></div>`;
    if (s.kind === "choose" || v.phase === "host-check")
      return `${head}${letters}<div class="panel center"><h2>${esc(ui("detectives.check"))}</h2><p>${esc(ui("detectives.checkSub"))}</p></div>`;
    const sums = s.questions
      ? s.questions.map((q) => questionLine(q))
      : lang() === "hu"
        ? (s.card?.sumsHu ?? [])
        : (s.card?.sums ?? []);
    fields(cx, CODE_LENGTH, "code", 1);
    const l = cx.local;
    const story = s.card
      ? `<h2>${esc(s.card.title[lang()])}</h2><p>${esc(s.card.story[lang()])}</p>`
      : "";
    const rows = sums
      .map(
        (t, i) =>
          `<li><button class="btn sumline${i === l.cur ? " on" : ""}" type="button" data-act="g:field" data-i="${i}" data-fid="f${i}" aria-pressed="${i === l.cur}"><span class="sum">${esc(t)}</span><b class="digit">${esc(l.typed[i] || "?")}</b></button></li>`,
      )
      .join("");
    const ready = l.typed.every((c) => /^\d$/.test(c));
    const tries =
      v.attempts > 0 ? `<p class="hint">${esc(ui("detectives.tries", { n: v.attempts }))}</p>` : "";
    return `${head}${letters}<div class="qa"><div class="qside">${story}<ol class="sums">${rows}</ol>${tries}</div><div class="answers"><h2 class="sr">${esc(ui("detectives.enter"))}</h2><output class="typed" aria-label="${esc(ui("detectives.code"))}">${esc(l.typed.map((c) => c || "·").join(" "))}</output>${keysHtml(cx, ready, DIGITS)}</div></div>`;
  },
  act(name, el, _view, cx) {
    if (name === "g:field") {
      cx.local.cur = Number(el.dataset.i);
      return null;
    }
    if (name === "submit" && cx.local.typed.every((c) => /^\d$/.test(c)))
      return { kind: "answer", code: cx.local.typed.join("") };
    return null;
  },
  note(prev, view) {
    const a = prev as View;
    const b = view as View;
    if (b.completed > a.completed || (b.mission > a.mission && a.phase !== "host-check"))
      return { good: true, text: ui("detectives.cracked", { n: a.mission }) };
    if (b.attempts > a.attempts) return { good: false, text: ui("detectives.wrong") };
    return null;
  },
};
