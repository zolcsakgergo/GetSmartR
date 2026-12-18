import type { AnswerSpec, AnswerValue } from "@getsmartr/core";
import type { PlayerSession } from "../src/index.ts";

/** The right answer for a question, computed from its answer spec. */
export function correct(spec: AnswerSpec): number | boolean | { n: number; d: number } | number[] {
  switch (spec.kind) {
    case "number":
      return spec.value;
    case "choice":
      return spec.correct;
    case "truefalse":
      return spec.value;
    case "fraction":
      return { n: spec.n, d: spec.d };
    case "ordering":
      return [...spec.order];
    case "code":
      throw new Error("Rounds of the old games never ask for a code");
  }
}

/** The right answer for any question, including a vault code, for tests that play the hosted games. */
export function correctAny(spec: AnswerSpec): AnswerValue {
  return spec.kind === "code" ? spec.digits : correct(spec);
}

export const until = async (cond: () => boolean, ms = 4000): Promise<void> => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("Timed out waiting for a condition");
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** Answers every question right (or every one wrong) as fast as the pause allows, until the round ends. */
export function autoplay(p: PlayerSession, opts: { wrong?: boolean } = {}): () => void {
  let stop = false;
  const loop = async () => {
    while (!stop && p.current.phase !== "results" && p.current.phase !== "ended") {
      const q = p.current.round?.question;
      if (q && p.current.round?.started) {
        const right = correct(q.answer);
        p.answer(opts.wrong ? (typeof right === "number" ? right + 1 : false) : right);
      }
      await new Promise((r) => setTimeout(r, 350));
    }
  };
  void loop();
  return () => {
    stop = true;
  };
}
