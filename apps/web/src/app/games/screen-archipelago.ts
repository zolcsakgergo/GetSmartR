import "./strings.ts";
import { CHALLENGE_SQUARES } from "@getsmartr/core";
import { dieIcon, esc } from "../dom.ts";
import { lang, ui } from "../i18n.ts";
import {
  answerFrom,
  answerHtml,
  type GameUi,
  type HiddenQuestion,
  type Kind,
  questionLine,
} from "../table.ts";

interface View {
  square: number;
  turn: number;
  die: number | null;
  lastRiskMove: number | null;
  step:
    | { kind: "roll" }
    | {
        kind: "question";
        challenge: boolean;
        square: number;
        die: number;
        question?: HiddenQuestion;
        card?: { question: Record<"en" | "hu", string>; answerKind?: Kind };
      }
    | { kind: "done" };
}

const FINISH = 60;
const signed = (n: number): string => `${n < 0 ? "−" : "+"}${Math.abs(n)}`;

function track(at: number): string {
  const cells = Array.from({ length: FINISH + 1 }, (_, i) => {
    const hard = (CHALLENGE_SQUARES as readonly number[]).includes(i);
    const label =
      i === FINISH
        ? ui("archipelago.finish")
        : hard
          ? ui("archipelago.challengeAt", { n: i })
          : String(i);
    return `<li class="sq${i === at ? " here" : ""}${hard ? " hard" : ""}${i < at ? " past" : ""}"${i === at ? ' aria-current="step"' : ""} aria-label="${esc(label)}"><span aria-hidden="true">${i === FINISH ? "⚑" : i}</span>${hard ? '<i aria-hidden="true">!</i>' : ""}</li>`;
  }).join("");
  return `<ol class="track" aria-label="${esc(ui("archipelago.track", { n: at, total: FINISH }))}">${cells}</ol>`;
}

export const screen: GameUi = {
  key: (v) => `${(v as View).step.kind}${(v as View).turn}`,
  play(view, cx) {
    const v = view as View;
    const s = v.step;
    const head = `<p class="kind">${esc(ui("archipelago.on", { n: v.square, total: FINISH }))}</p>${track(v.square)}`;
    if (s.kind === "done")
      return `${head}<div class="panel center"><h2>${esc(ui("archipelago.done"))}</h2>${cx.alone ? "" : `<p>${esc(ui("tableWait"))}</p>`}</div>`;
    if (s.kind === "roll")
      return `${head}<button class="btn primary big" type="button" data-act="g:roll" data-fid="roll"${cx.wait ? " disabled" : ""}>${dieIcon}<span>${esc(ui("archipelago.roll"))}</span></button>`;
    const q = s.question;
    const text = q ? questionLine(q) : (s.card?.question[lang()] ?? "");
    return `${head}<div class="qa"><div class="qside"><p class="kind">${esc(ui(s.challenge ? "archipelago.challenge" : "archipelago.rolled", { n: s.die }))}</p><div class="panel qcard"><div class="eq" aria-label="${esc(text)}">${esc(text)}</div></div><p class="hint">${esc(ui(s.challenge ? "archipelago.challengeHint" : "archipelago.hint"))}</p></div><div class="answers"><h2 class="sr">${esc(ui("typeAnswer"))}</h2>${answerHtml(cx, q ?? { op: "printed", ...s.card })}</div></div>`;
  },
  act(name, el, view, cx) {
    const s = (view as View).step;
    if (name === "g:roll" && s.kind === "roll") return { kind: "roll" };
    if (s.kind !== "question") return null;
    const value = answerFrom(name, el, s.question ?? { op: "printed" }, cx);
    return value === null ? null : { kind: "answer", value };
  },
  note(prev, view) {
    const a = prev as View;
    const b = view as View;
    if (b.turn <= a.turn) return null;
    if (b.step.kind === "done" && b.square >= FINISH)
      return { good: true, text: ui("archipelago.arrived") };
    const risk = b.lastRiskMove;
    const net = b.square - (risk ?? 0);
    const text =
      risk === null
        ? ui(net >= a.square ? "archipelago.right" : "archipelago.wrong", { n: b.square })
        : ui("archipelago.risk", { move: signed(risk), n: b.square });
    return { good: risk === null ? net >= a.square : risk > 0, text };
  },
};
