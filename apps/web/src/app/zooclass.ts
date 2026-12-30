import "./zooclass.css";
import "./zoo-map.css";
import { esc } from "./dom.ts";
import { gameName, ui, word } from "./i18n.ts";
import { formatClock } from "./view.ts";
import { crowd, type Panel, spot } from "./zoo-crowd.ts";
import type { Racer } from "./zoo-map.ts";
import { along, BOARD_H, BOARD_W, trail } from "./zoo-trail.ts?class";

// Copies of zoo-map.ts's: a chunk shared with the race puts it over its size cap. zoo-animals.test.ts holds the animals alike.
function starMeter(root: HTMLElement, count: number, goal: number, label: string) {
  root.hidden = !goal;
  if (!goal) return;
  (root.firstElementChild as HTMLElement).textContent = `★ ${count} / ${goal}`;
  const bar = root.lastElementChild as HTMLProgressElement;
  bar.max = goal;
  bar.value = count;
  bar.setAttribute("aria-label", label);
}

const ANIMALS = ["fox", "rabbit", "panda", "elephant", "lion"] as const;
// The empty elephant slot keeps the nickname indexes aligned with ANIMALS.
const NAMED = [["Fox", "Róka"], ["Rabbit", "Nyuszi"], ["Panda"], [], ["Lion", "Oroszlán"]] as const;
function zooAnimal(r: { id: string; nickname: string }): number {
  const word = r.nickname.split(" ")[1] ?? "";
  const named = NAMED.findIndex((words) => (words as readonly string[]).includes(word));
  return named < 0 ? (Number(r.id.slice(1)) - 1) % ANIMALS.length : named;
}

type Ranked = Racer & { rank: number };

export type ClassRace = {
  rows: readonly Ranked[];
  course: number;
  startAt: number;
  endsAt: number;
  stars?: { count: number; goal: number } | undefined;
  /** Children knocking while the round runs. */
  knocking?: number;
  /** A knockout round: its places, who is still in, and which round of how many this is. */
  cup?: { places: number; ids: readonly string[]; round: number; rounds: number } | undefined;
  /** What the teacher reads and presses between rounds, shown over the trail. */
  end?: string;
};

/** One piece of the toy board with a stone for every pace, as the children's race draws it. */
function board({ x, y, w, h, top }: Panel, course: number) {
  let stones = "";
  for (let i = 1; i < course; i++) {
    const [cx, cy] = trail(along(i, course));
    stones += `<ellipse cx="${cx}" cy="${cy}" rx="16" ry="9.5"/>`;
  }
  return `<svg aria-hidden="true" style="left:${x}px;top:${y}px" width="${w}" height="${h}" viewBox="0 ${top} ${BOARD_W} ${(h / w) * BOARD_W}"><image href="/zoo/board-${course > 24 ? 56 : 24}.webp" width="${BOARD_W}" height="${BOARD_H}"/>${stones}</svg>`;
}

/** The race on the big screen: the whole page, kept in place while the host screen redraws under it. */
export function classScreen(shut: () => void, act: (name: string, el: HTMLElement) => void) {
  const root = document.createElement("section");
  root.className = "zoo-class";
  root.setAttribute("aria-label", gameName("zoo"));
  root.innerHTML = `<header><h1>${gameName("zoo")}</h1><div class="class-info"><b></b><button type="button" class="let" hidden></button><div class="class-stars" hidden><span></span><progress></progress></div></div><time role="timer"></time><button type="button" class="full" aria-label="${word("Full screen", "Teljes képernyő")}">⛶</button><button type="button" class="shut" aria-label="${word("Back to the page", "Vissza az oldalra")}">✕</button></header><div class="trail"><div></div><s hidden></s><output></output></div><ol></ol><div class="end" hidden></div>`;
  const part = <T extends Element = HTMLElement>(s: string) =>
    root.querySelector(s) as unknown as T;
  const trail = part(".trail");
  const faces = new Map<string, HTMLElement>();
  let race: ClassRace | undefined;

  const full = part<HTMLButtonElement>(".full");
  full.hidden = !document.fullscreenEnabled;
  full.addEventListener("click", () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  });
  part(".shut").addEventListener("click", shut);
  const lets = part<HTMLButtonElement>(".let");
  lets.addEventListener("click", () => act("admitAll", lets));
  // The race sits outside the host screen, so the buttons between rounds are handed back to it.
  const after = part(".end");
  after.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (el) act(el.dataset.act as string, el);
  });
  const onEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape") shut();
  };
  document.addEventListener("keydown", onEscape);
  // The page behind is out of reach while the race covers it; the status line still speaks.
  const status = document.getElementById("status");
  const covered = [...(status?.parentElement ?? document.body).children].filter(
    (el): el is HTMLElement => el instanceof HTMLElement && !el.inert && el !== status,
  );
  for (const el of covered) el.inert = true;
  document.documentElement.classList.add("zoo-lock");
  document.body.append(root);
  part(".shut").focus();

  function draw() {
    if (!race) return;
    const { rows, course, startAt, endsAt, cup, end = "", stars } = race;
    starMeter(
      part(".class-stars"),
      stars?.count ?? 0,
      stars?.goal ?? 0,
      word("Class stars", "Osztálycsillagok"),
    );
    const now = Date.now();
    const ranked = [...rows].sort((a, b) => a.rank - b.rank);
    const still = cup ? ranked.filter((r) => cup.ids.includes(r.id)) : ranked;
    // Once a knockout round is over the places are filled, by those home and then by those furthest along.
    const home = end ? still.slice(0, cup?.places) : still.filter((r) => r.score >= course);
    const final = cup?.places === 1;
    const left = Math.max(0, (cup?.places ?? 0) - home.length);
    part("h1").textContent = cup
      ? final
        ? word("Final", "Döntő")
        : word(`Round ${cup.round} of ${cup.rounds}`, `${cup.round}. kör / ${cup.rounds}`)
      : gameName("zoo");
    part("header b").textContent = !cup
      ? word(`${home.length} of ${rows.length} home`, `Célban: ${home.length} / ${rows.length}`)
      : final
        ? word(
            "First finalist home wins. If time runs out, the finalist furthest along wins.",
            "Az a döntős nyer, aki elsőként célba ér. Ha lejár az idő, az nyer, aki a legmesszebb jutott.",
          )
        : word(`${left} of ${cup.places} places left`, `Szabad hely: ${left} / ${cup.places}`);
    lets.hidden = !race.knocking;
    lets.textContent = `${ui("letAll")} (${race.knocking})`;
    after.hidden = !end;
    // Only a change is written, so a button is not replaced under the teacher's finger.
    if (after.dataset.html !== end) {
      after.dataset.html = end;
      after.innerHTML = end;
    }
    part("time").textContent = formatClock(endsAt - Math.max(now, startAt));
    part("output").textContent = now < startAt ? String(Math.ceil((startAt - now) / 1000)) : "";

    for (const [id, el] of faces)
      if (!rows.some((r) => r.id === id)) {
        el.remove();
        faces.delete(id);
      }
    const leaders = ranked.filter((r) => r.score > 0 && r.score < course).slice(0, 3);
    // The named ones are placed first, so each stands nearest its own stone.
    const order = [...leaders, ...ranked.filter((r) => !leaders.includes(r))];
    const els = order.map((r) => {
      let el = faces.get(r.id);
      if (!el) {
        el = document.createElement("i");
        el.classList.add(ANIMALS[zooAnimal(r)] ?? "fox");
        el.dataset.id = r.id;
        el.innerHTML = `<em>${esc(r.nickname)}</em>`;
        trail.append(el);
        faces.set(r.id, el);
      }
      // Each of the first three shares a colour between its name and its ring.
      el.dataset.place = String(leaders.indexOf(r) + 1);
      (el.firstElementChild as HTMLElement).hidden = !leaders.includes(r);
      return el;
    });
    const {
      map,
      size,
      faces: put,
    } = crowd(
      order.map((r, i) => ({
        score: r.score,
        // A hidden name is 0 wide.
        tag: ((els[i] as HTMLElement).firstElementChild as HTMLElement).offsetWidth,
      })),
      course,
      trail.clientWidth,
      trail.clientHeight,
    );
    const drawn = `${course} ${map.list.map((p) => [p.x, p.y, p.w]).join()}`;
    const ground = part(".trail div");
    if (ground.dataset.drawn !== drawn) {
      ground.dataset.drawn = drawn;
      ground.innerHTML = map.list.map((p) => board(p, course)).join("");
    }
    order.forEach((r, i) => {
      const el = els[i] as HTMLElement;
      const at = put[i];
      el.hidden = !at;
      if (!at) return;
      const ran = Math.abs(r.score - Number(el.dataset.score ?? r.score));
      el.style.setProperty("--pace", `${Math.min(1500, 450 + 230 * ran)}ms`);
      el.dataset.score = String(r.score);
      el.classList.toggle("out", !!cup && !cup.ids.includes(r.id));
      el.style.width = el.style.height = `${size - 2}px`;
      el.style.left = `${at.x}px`;
      el.style.top = `${at.y}px`;
    });
    // The last place's line, across the trail once someone holds it.
    const line = cup && !final ? (still[cup.places - 1]?.score ?? 0) : 0;
    const mark = part(".trail s");
    mark.hidden = !line;
    if (line) {
      const { x, y, dx, dy } = spot(line, course, map);
      Object.assign(mark.style, {
        left: `${x}px`,
        top: `${y}px`,
        // The holder of that place stands on it, so it reaches out on both sides of their face.
        width: `${Math.max(120 * map.k, 2.2 * size)}px`,
        rotate: `${Math.atan2(dy, dx) + Math.PI / 2}rad`,
      });
    }

    // A knockout shows every place there is to fill.
    part("ol").innerHTML = Array.from(
      { length: cup ? cup.places : Math.max(3, Math.min(10, home.length)) },
      (_, i) => {
        const r = home[i];
        return r
          ? `<li><i class="${ANIMALS[zooAnimal(r)]}"></i>${i + 1}. ${esc(r.nickname)}</li>`
          : `<li class="open">${i + 1}.</li>`;
      },
    ).join("");
  }
  const sizes = new ResizeObserver(draw);
  sizes.observe(trail);

  return {
    update(next: ClassRace) {
      race = next;
      draw();
    },
    remove() {
      sizes.disconnect();
      document.removeEventListener("keydown", onEscape);
      for (const el of covered) el.inert = false;
      document.documentElement.classList.remove("zoo-lock");
      if (document.fullscreenElement) void document.exitFullscreen();
      const held = root.contains(document.activeElement);
      root.remove();
      if (held) document.getElementById("view")?.focus({ preventScroll: true });
    },
  };
}

/** The trail on the teacher's board when the class screen is shut: everyone a face, those level in columns of their own, the leader named. */
export function zooMap(racers: readonly Racer[], course: number, label: string): string {
  const paces = new Map<number, Racer[]>();
  for (const r of racers) paces.set(r.score, [...(paces.get(r.score) ?? []), r]);
  const lead = [...racers].sort((a, b) => b.score - a.score)[0];
  const marks: string[] = [];
  let rows = 7;
  for (const [score, level] of paces) {
    const ends = score === 0 || score === course;
    const cols = ends ? Math.ceil(level.length / 7) : level.length > 7 ? 2 : 1;
    rows = Math.max(rows, Math.ceil(level.length / cols));
    level.forEach((r, k) => {
      // Columns grow into the trail from either end of it, and to both sides of a pace between.
      const x = (k % cols) - (score === 0 ? 0 : score === course ? cols - 1 : (cols - 1) / 2);
      const name = r === lead && score ? `<em>${esc(r.nickname)}</em>` : "";
      marks.push(
        `<i class="${ANIMALS[zooAnimal(r)]}" data-id="${esc(r.id)}" style="--x:${score / course};--c:${x};--y:${Math.floor(k / cols)}">${name}</i>`,
      );
    });
  }
  return `<div class="zoo-map big" role="img" aria-label="${esc(label)}"><div style="--rows:${rows}">${marks.join("")}<b></b></div></div>`;
}
