import type { AnswerValue, GameState, Minigame, Question } from "@getsmartr/core";

/**
 * Takes one answer into a kid's own game, as the host does and as a kid's page does again after a reload. It is
 * scored in the time the host believed and rated in the time the kid reported, which picks the next question.
 */
export function gradeAnswer(
  game: Minigame,
  state: GameState,
  question: Question,
  value: AnswerValue,
  scoredMs: number,
  ratedMs: number,
) {
  const out = game.answer(state, question, value, scoredMs);
  if (!out.outcome || ratedMs === scoredMs) return out;
  const rated = game.answer(state, question, value, ratedMs);
  return { ...out, state: { ...out.state, learner: rated.state.learner } };
}
