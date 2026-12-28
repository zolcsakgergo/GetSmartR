import "./strings.ts";
import { esc } from "../dom.ts";
import { lang, ui } from "../i18n.ts";
import {
  answerFrom,
  answerHtml,
  type GameUi,
  type HiddenQuestion,
  questionLine,
} from "../table.ts";

type Risk = "low" | "medium" | "high";
interface View {
  tokens: number;
  round: number;
  risk: Risk | null;
  step:
    | { kind: "choose"; choices: Risk[] }
    | {
        kind: "question";
        risk: Risk;
        question?: HiddenQuestion;
        card?: { question: string; questionHu: string };
      }
    | { kind: "done" };
}

/** What each risk wins and loses, from the rules of the game. */
const STAKES: Record<Risk, [number, number]> = { low: [2, 2], medium: [6, 4], high: [12, 6] };
const RISKS: Risk[] = ["low", "medium", "high"];
const signed = (n: number): string => `${n < 0 ? "−" : "+"}${Math.abs(n)}`;

export const screen: GameUi = {
  key: (v) => `${(v as View).step.kind}${(v as View).round}`,
  play(view, cx) {
    const v = view as View;
    const s = v.step;
    if (s.kind === "done")
      return `<div class="panel center"><h2>${esc(ui("fortune.done"))}</h2>${cx.alone ? "" : `<p>${esc(ui("tableWait"))}</p>`}</div>`;
    const round = `<p class="kind">${esc(ui("fortune.round", { n: Math.min(10, v.round + 1) }))}</p>`;
    if (s.kind === "choose")
      return `${round}<h2>${esc(ui("fortune.pick"))}</h2><div class="risks">${RISKS.map((r) => {
        const [win, loss] = STAKES[r];
        const off = !s.choices.includes(r) || cx.wait;
        return `<button class="btn big risk" type="button" data-act="g:risk" data-risk="${r}" data-fid="r-${r}"${off ? " disabled" : ""}><strong>${esc(ui(`fortune.${r}`))}</strong><span>${esc(ui("fortune.stakes", { win, loss }))}</span></button>`;
      }).join("")}</div>`;
    const q = s.question;
    const text = q ? questionLine(q) : lang() === "hu" ? s.card?.questionHu : s.card?.question;
    return `${round}<div class="qa"><div class="qside"><p class="kind">${esc(ui(`fortune.${s.risk}`))}</p><div class="panel qcard"><div class="eq" aria-label="${esc(text ?? "")}">${esc(text ?? "")}</div></div></div><div class="answers"><h2 class="sr">${esc(ui("typeAnswer"))}</h2>${answerHtml(cx, q ?? { op: "printed", signed: true })}</div></div>`;
  },
  act(name, el, view, cx) {
    const s = (view as View).step;
    if (name === "g:risk" && s.kind === "choose") return { kind: "choose", risk: el.dataset.risk };
    if (s.kind !== "question") return null;
    const value = answerFrom(name, el, s.question ?? { op: "printed" }, cx);
    return value === null ? null : { kind: "answer", value };
  },
  note(prev, view) {
    const d = (view as View).tokens - (prev as View).tokens;
    if ((view as View).round <= (prev as View).round) return null;
    return d > 0
      ? { good: true, text: ui("fortune.right", { n: signed(d) }) }
      : { good: false, text: ui("fortune.wrong", { n: signed(d) }) };
  },
};
