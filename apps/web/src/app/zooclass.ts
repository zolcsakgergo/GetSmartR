import "./zooclass.css";
import { esc } from "./dom.ts";
import { gameName, ui, word } from "./i18n.ts";
import { formatClock } from "./view.ts";
import { ANIMALS, type Racer, starMeter, zooAnimal } from "./zoo-map.ts";

type Ranked = Racer & { rank: number };

export type ClassRace = {
  rows: readonly Ranked[];
  course: number;
  startAt: number;
  endsAt: number;
  stars?: { count: number; goal: number } | undefined;
  /** Children waiting to be let into the knockout round under way. */
  knocking?: number;
  /** A knockout round: its places, who is still in, and which round of how many this is. */
  cup?: { places: number; ids: readonly string[]; round: number; rounds: number } | undefined;
  /** What the teacher reads and presses between rounds, shown over the trail. */
  end?: string;
};

/**
 * Where each face sits over its own pace: the lowest free spot, stepping a face aside before stacking
 * too high, and smaller faces once the trail is full, so none ever covers another.
 */
function swarm(
  rows: readonly Ranked[],
  course: number,
  wide: number,
  tall: number,
  biggest: number,
) {
  for (let size = biggest; ; size *= 0.9) {
    const rowsFit = Math.max(1, Math.floor(tall / size));
    const put: { r: Ranked; x: number; row: number }[] = [];
    let fits = true;
    for (const r of rows) {
      const from = (r.score / course) * (wide - size) + size / 2;
      let x = from;
      let row = rowsFit;
      for (let d = 0; d < 10 && row >= rowsFit; d++) {
        const step = d % 2 ? Math.ceil(d / 2) : -d / 2;
        x = Math.max(size / 2, Math.min(wide - size / 2, from + step * size));
        row = 0;
        while (put.some((p) => p.row === row && Math.abs(p.x - x) < size)) row++;
      }
      fits &&= row < rowsFit;
      put.push({ r, x, row });
    }
    if (fits || size < 16) return { put, size };
  }
}

/** The race on the big screen: the whole page, kept in place while the host screen redraws under it. */
export function classScreen(shut: () => void, act: (name: string, el: HTMLElement) => void) {
  const root = document.createElement("section");
  root.className = "zoo-class";
  root.setAttribute("aria-label", gameName("zoo"));
  root.innerHTML = `<header><h1>${gameName("zoo")}</h1><b></b><button type="button" class="let" hidden></button><div class="class-stars" hidden><span></span><progress></progress></div><time role="timer"></time><button type="button" class="full" aria-label="${word("Full screen", "Teljes képernyő")}">⛶</button><button type="button" class="shut" aria-label="${word("Back to the page", "Vissza az oldalra")}">✕</button></header><div class="trail"><u></u><s hidden></s><output></output></div><ol></ol><div class="end" hidden></div>`;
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
        : word(`Round ${cup.round} of ${cup.rounds}`, `Forduló: ${cup.round} / ${cup.rounds}`)
      : gameName("zoo");
    part("header b").textContent = !cup
      ? word(`${home.length} of ${rows.length} home`, `Célban: ${home.length} / ${rows.length}`)
      : final
        ? word(
            "First finalist home, or furthest at 5:00, wins",
            "A döntősök közül az első a célban vagy 5:00-kor elöl nyer",
          )
        : word(`${left} of ${cup.places} places left`, `Szabad hely: ${left} / ${cup.places}`);
    // The last place's line, once someone holds it.
    const line = cup && !final ? (still[cup.places - 1]?.score ?? 0) : 0;
    const mark = part(".trail s");
    mark.hidden = !line;
    mark.style.left = `calc(12px + ${line / course} * (100% - 24px))`;
    // Only a knockout seats a child in a round under way, so only it asks for one to be let in from here.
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

    // The names of the first three need room above the faces.
    const wide = trail.clientWidth - 24;
    const tall = trail.clientHeight - 130;
    const big = rows.length > 20 ? 54 : rows.length > 10 ? 66 : 84;
    const biggest = Math.max(24, big * Math.min(1, wide / 1500));
    const leaders = ranked.filter((r) => r.score > 0 && r.score < course).slice(0, 3);
    // The named ones are placed last, the first of them very last, so each sits on top of its column.
    const order = [...ranked.filter((r) => !leaders.includes(r)), ...[...leaders].reverse()];
    const { put, size } = swarm(order, course, wide, tall, biggest);
    for (const [id, el] of faces)
      if (!rows.some((r) => r.id === id)) {
        el.remove();
        faces.delete(id);
      }
    const tags: { x: number; y: number; half: number }[] = [];
    for (const { r, x, row } of put) {
      let el = faces.get(r.id);
      if (!el) {
        el = document.createElement("i");
        el.classList.add(ANIMALS[zooAnimal(r)] ?? "fox");
        el.dataset.id = r.id;
        el.innerHTML = `<em>${esc(r.nickname)}</em>`;
        trail.append(el);
        faces.set(r.id, el);
      }
      const ran = Math.abs(r.score - Number(el.dataset.score ?? r.score));
      el.style.setProperty("--pace", `${Math.min(1500, 450 + 230 * ran)}ms`);
      el.dataset.score = String(r.score);
      el.classList.toggle("out", !!cup && !cup.ids.includes(r.id));
      el.style.width = el.style.height = `${size - 2}px`;
      el.style.left = `${12 + x}px`;
      el.style.bottom = `${36 + row * size}px`;
      const tag = el.firstElementChild as HTMLElement;
      // Each of the first three shares a colour between its name and its ring.
      el.dataset.place = String(leaders.indexOf(r) + 1);
      tag.hidden = !leaders.includes(r);
      if (tag.hidden) continue;
      // Above every face and earlier name that shares its width. A small step aside that still keeps the
      // name over its own face can spare it from floating above a neighbour's column.
      const half = tag.offsetWidth / 2;
      let best = { dx: 0, y: Number.POSITIVE_INFINITY };
      for (const dx of [0, 8, -8, 16, -16, 24, -24, 32, -32]) {
        if (Math.abs(dx) >= half) continue;
        const under = put.filter((p) => Math.abs(p.x - x - dx) < half + size / 2);
        let y = 36 + (Math.max(row, ...under.map((p) => p.row)) + 1) * size;
        while (tags.some((t) => Math.abs(t.x - x - dx) < t.half + half && Math.abs(t.y - y) < 26))
          y += 26;
        if (y < best.y) best = { dx, y };
      }
      tags.push({ x: x + best.dx, y: best.y, half });
      tag.style.bottom = `${best.y - 36 - row * size}px`;
      tag.style.marginLeft = `${best.dx}px`;
      // A name that still has to float is tied to its face by a line.
      tag.style.setProperty("--stem", `${Math.max(0, best.y - 36 - (row + 1) * size)}px`);
      tag.style.setProperty("--dx", `${best.dx}px`);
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
      root.remove();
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
