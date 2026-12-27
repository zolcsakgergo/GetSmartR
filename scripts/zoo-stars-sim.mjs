// These assumed children are not observations: the model uses the approved plan's accuracy, speed and offer assumptions.
import { defaultCatalog, newLearner } from "../packages/core/src/index.ts";
import { zooStarGoal } from "../packages/rooms/src/games/driver.ts";
import { driver } from "../packages/rooms/src/games/zoo.ts";

let seed = 5;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const normal = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const kid = () => ({
  accuracy: clamp(0.75 + 0.1 * normal(), 0.45, 0.97),
  speed: clamp(0.42 + 0.12 * normal(), 0.15, 0.9),
});

function race(kids, course, end, eligible, places = 0) {
  const racers = kids.map((k, i) => ({
    k,
    i,
    time: 0,
    reached: 0,
    next: 0,
    action: "",
    done: false,
    offers: 0,
    taken: 0,
    state: driver.init({
      seats: [{ id: `p${i}`, levels: {}, learner: newLearner() }],
      seed: `class-${i}`,
      catalog: defaultCatalog,
      skills: ["add.within10"],
      mode: "own-level",
      levels: {},
      settings: { course },
    }),
  }));
  const tables = racers.map((r) => ({
    get state() {
      return r.state;
    },
  }));
  function plan(r) {
    const v = driver.view(r.state, `p${r.i}`);
    const gap = Math.max(0, v.gapMs);
    if (v.offerMs) {
      r.action = v.pair?.length ? "crate" : "stones";
      r.next =
        r.time + (r.action === "crate" ? 2500 + 3000 * random() : gap + 1500 + 1500 * random());
    } else {
      r.action = "answer";
      r.next =
        r.time +
        gap +
        Math.max(
          1200,
          v.limitMs * r.k.speed * (r.state.pick ? 1.25 : 1) * Math.exp(0.45 * normal()),
        );
    }
  }
  racers.forEach(plan);
  let qualified = 0;
  for (;;) {
    let next;
    for (const r of racers) if (!r.done && (!next || r.next < next.next)) next = r;
    if (!next || next.next >= end) break;
    const r = next;
    const before = r.state;
    const action = { index: before.index };
    if (r.action === "crate") {
      r.offers++;
      action.boost = random() < 0.6 ? 1 + Number(random() < 0.5 && before.pair.length > 1) : 0;
      if (action.boost) r.taken++;
    } else if (r.action === "stones") {
      action.stones = r.k.accuracy + 0.05 * normal() < 0.65 ? 1 : r.k.accuracy < 0.82 ? 2 : 3;
    } else {
      const p = clamp(
        r.k.accuracy + (before.fact.again ? 0.1 : before.pick ? -0.12 : 0) + (before.owl ? 0.1 : 0),
        0,
        0.98,
      );
      action.value = before.fact.solution + Number(random() >= p);
    }
    const stamped = driver.stamp(before, action, tables, r.next);
    const after = driver.act(before, `p${r.i}`, stamped, r.next - r.time);
    if (after === before)
      throw Error(
        `Refused ${r.action} at ${r.next}: ${JSON.stringify(driver.view(before, `p${r.i}`))}`,
      );
    if (after.pos > before.pos) r.reached = r.next;
    r.state = after;
    r.time = r.next;
    if (driver.finished(after)) {
      r.done = true;
      if (eligible.has(r.i) && ++qualified >= places && places) break;
    } else plan(r);
  }
  return racers;
}

const samples = Number(process.argv[2] ?? 100);
const sizes = [10, 28, 40];
const shortSizes = Array.from({ length: 31 }, (_, i) => i + 10);
const candidates = [0.75, 0.7, 0.65, 0.6, 0.59, 0.55, 0.5];
const shortOnly = process.argv[3] === "short";
for (const course of shortOnly ? [24] : [24, 56])
  for (const size of course === 24 ? shortSizes : sizes) {
    const reachedByGoal = candidates.map(() => 0);
    let reached = 0,
      stars = 0,
      offers = 0,
      taken = 0;
    for (let n = 0; n < samples; n++) {
      const kids = Array.from({ length: size }, kid);
      const out = race(
        kids,
        course,
        course === 24 ? 180000 : 300000,
        new Set(kids.map((_, i) => i)),
      );
      const count = out.reduce((sum, r) => sum + r.state.stars, 0);
      stars += count;
      offers += out.reduce((sum, r) => sum + r.offers, 0);
      taken += out.reduce((sum, r) => sum + r.taken, 0);
      reached += Number(count >= zooStarGoal(course, size));
      if (course === 24)
        candidates.forEach((value, i) => {
          reachedByGoal[i] += Number(count >= Math.round(value * size));
        });
    }
    console.log(
      JSON.stringify({
        kind: "race",
        course,
        size,
        samples,
        goal: zooStarGoal(course, size),
        reached,
        meanStars: stars / samples,
        offers,
        taken,
        ...(course === 24
          ? { candidates: Object.fromEntries(candidates.map((v, i) => [v, reachedByGoal[i]])) }
          : {}),
      }),
    );
  }
for (const size of shortOnly ? [] : sizes) {
  let reachedCup = 0,
    reachedRound = 0,
    rounds = 0,
    stars = 0;
  for (let n = 0; n < samples; n++) {
    const kids = Array.from({ length: size }, kid);
    let eligible = new Set(kids.map((_, i) => i));
    let total = 0;
    for (;;) {
      const places = eligible.size > 5 ? Math.ceil(eligible.size / 2) : 1;
      const out = race(kids, 56, 300000, eligible, places);
      const count = out.reduce((sum, r) => sum + r.state.stars, 0);
      total += count;
      rounds++;
      reachedRound += Number(count >= zooStarGoal(56, size));
      if (places === 1) break;
      eligible = new Set(
        out
          .filter((r) => eligible.has(r.i))
          .sort((a, b) => b.state.pos - a.state.pos || a.reached - b.reached)
          .slice(0, places)
          .map((r) => r.i),
      );
    }
    stars += total;
    reachedCup += Number(total >= zooStarGoal(56, size));
  }
  console.log(
    JSON.stringify({
      kind: "cup",
      size,
      samples,
      goal: zooStarGoal(56, size),
      reachedCup,
      rounds,
      reachedRound,
      meanCupStars: stars / samples,
    }),
  );
}
