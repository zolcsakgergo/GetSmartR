/** A child alone races their own last race. Recording and comparing only: the race's board draws it. */
import { word } from "./i18n.ts";
import { formatClock } from "./view.ts";

/** One solo race as it was run: `at[n]` is how long after Go, in ms, the child reached pace n + 1. */
export type Run = { course: number; at: number[] };
/** The last race as it stands at this moment: its paces, its name and the line about it. */
export type Ghost = { paces: number; name: string; line: string };

// The page's memory and nowhere else: a reload forgets the race, and none of it is sent.
let last: Run | undefined;
export const keep = (run: Run) => {
  last = run;
};
/** The race to run against on this course: the last one, only if it was as long. */
export const rivalFor = (course: number) => (last?.course === course ? last : undefined);

/** Notes the time of every pace newly reached; one answer can run several. */
export function reach(run: Run, paces: number, ms: number) {
  while (run.at.length < paces) run.at.push(ms);
}
export const pacesAt = (run: Run, ms: number) => run.at.filter((t) => t <= ms).length;

const paced = (n: number) => word(`${n} ${n === 1 ? "pace" : "paces"}`, `${n} lépés`);
const home = ({ course, at }: Run) => at.length === course;
/** `bare` where both races got home: two times then say it all, and the line stays short on a phone. */
function how(run: Run, bare: boolean) {
  if (!home(run)) return paced(run.at.length);
  const time = formatClock(run.at.at(-1) as number);
  return bare ? time : word(`waterfall in ${time}`, `vízesés ${time} alatt`);
}
function gap(n: number) {
  if (!n) return word("Level with your last race", "Fej fej mellett az előző versenyeddel");
  const paces = Math.abs(n);
  return n > 0
    ? word(`${paced(paces)} behind your last race`, `Az előző versenyed ${paces} lépéssel előtted`)
    : word(
        `${paced(paces)} ahead of your last race`,
        `Az előző versenyed ${paces} lépéssel mögötted`,
      );
}

/** `ms` is the time since Go, or, once `over`, the time at which this race ended. */
export function ghost(rival: Run, run: Run, ms: number, over: boolean): Ghost {
  const paces = pacesAt(rival, ms);
  const bare = home(run) && home(rival);
  return {
    paces,
    name: word("Your last race", "Az előző versenyed"),
    line: over
      ? word(
          `This time: ${how(run, bare)}. Your last race: ${how(rival, bare)}.`,
          `Most: ${how(run, bare)}. Az előző versenyed: ${how(rival, bare)}.`,
        )
      : gap(paces - run.at.length),
  };
}
