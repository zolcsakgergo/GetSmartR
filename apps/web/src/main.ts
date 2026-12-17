import "./kit/kit.css";
import "./app/app.css";
import { startApp } from "./app/app.ts";
import "./rooms.ts";
import * as core from "@getsmartr/core";
import { createBrowserMemory } from "@getsmartr/memory";

/** The screens start here. The engine also stays on `window.gsr` for the dev harness, which plays a scripted Sprint. */
const memory = createBrowserMemory();
const learner = (memory.get("learner") as core.Learner | undefined) ?? core.newLearner();

function demoSprint(seed = "demo") {
  const config: core.GameConfig = {
    gameId: "sprint",
    catalog: core.defaultCatalog,
    seed,
    playerId: "dev",
    mode: "own-level",
    skillIds: core.warmupPool(core.defaultCatalog),
    learner,
  };
  let state = core.sprint.init(config);
  for (;;) {
    const step = core.sprint.next(state);
    if (step.done) break;
    const answer = step.question.answer;
    const value =
      answer.kind === "number" ? answer.value : answer.kind === "choice" ? answer.correct : 0;
    state = core.sprint.answer(state, step.question, value, 4000).state;
  }
  memory.set("learner", core.sprint.result(state).learner);
  return core.sprint.result(state);
}

Object.assign(window, { gsr: { ...core, memory, demoSprint } });
console.info("GetSmartR harness ready: gsr.demoSprint()");

const app = document.getElementById("app");
if (app) startApp(app);
