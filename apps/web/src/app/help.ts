import helpEn from "@getsmartr/content/help/en.json";
import helpHu from "@getsmartr/content/help/hu.json";
import {
  DEFAULT_POINTS,
  defaultCatalog,
  formatNumber,
  generateQuestion,
  type Locale,
  MINIGAME_DEFAULTS,
  type SkillSpec,
  scoreAnswer,
  TUG_BELL_MS,
  TUG_NOTCHES,
  WARMUP_QUESTIONS,
  warmupPool,
} from "@getsmartr/core";
import {
  CODE_LENGTH,
  COUNTDOWN_MS,
  MAX_PLAYERS,
  ROOM_LIFE_MS,
  TABLE_SIZES,
} from "@getsmartr/rooms";
import { CONFIG, MAX_SKILLS, MINUTES, TURN_SECONDS } from "./arena-rules.ts";
import "./help.css";
import { crossIcon, esc, render, tickIcon } from "./dom.ts";
import {
  archipelagoArt,
  arenaArts,
  balanceArt,
  bingoArt,
  conquestArt,
  detectivesArt,
  fortuneArt,
  gulpArt,
  juggleArt,
  napArt,
  pinitArt,
  product4Art,
  pyramidArt,
  raceArt,
  reefArt,
  sprintArt,
  survivalArt,
  targetArt,
  tricksArt,
  tugArt,
  warmupArt,
  zooArt,
} from "./drawings.ts";
import { mathsPaths } from "./help-paths.ts";
import { gameName, lang, modeName, skillName, ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { PlayView } from "./play.ts";
import type { Ctx, Screen, ScreenFactory } from "./screen.ts";
import { formatClock } from "./view.ts";

type HelpText = typeof helpEn;
/** Both catalogs have one shape; the compiler holds Hungarian to the English one. */
const TEXTS: Record<Locale, HelpText> = { en: helpEn, hu: helpHu };

type Vars = Record<string, string | number>;
const fill = (text: string, vars: Vars): string =>
  text.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all));

const SECTIONS = [
  "basics",
  "warmup",
  "sprint",
  "race",
  "survival",
  "points",
  "fortune",
  "archipelago",
  "detectives",
  "conquest",
  "tricks",
  "bingo",
  "pinit",
  "balance",
  "pyramid",
  "product4",
  "tug",
  "target",
  "nap",
  "gulp",
  "reef",
  "juggle",
  "zoo",
  "maths",
  "arena",
  "progress",
] as const;
type Section = (typeof SECTIONS)[number];
/** How much of the Sprint clock is left on the mock screen and in the Sprint drawing. */
const MOCK_LEFT = 0.63;
type GameSection = keyof HelpText["games"];
/** Games played only alone; every other game also runs in a Brain Arena. */
const SOLO_ONLY: readonly GameSection[] = ["warmup", "bingo"];

/** What each Fortune risk wins and loses, as the game's rules set them; the drawing shows them beside the text. */
const FORTUNE_STAKES = [
  [2, 2],
  [6, 4],
  [12, 6],
] as const;

/** The mock screen and the Sprint drawing use one real question, so its time limit sets their example points. */
const SAMPLE = generateQuestion(defaultCatalog, "help", "add.within20.carry", 0, 5);
const quick = (streakBefore: number) =>
  scoreAnswer({
    right: true,
    elapsedMs: SAMPLE.timeLimitMs / 5,
    timeLimitMs: SAMPLE.timeLimitMs,
    streakBefore,
  });

/** How to play: every playable game in detail, the points, the maths, and Brain Arenas. */
export function helpScreen(ctx: Ctx, back: ScreenFactory): Screen {
  function draw(): void {
    const tx = TEXTS[lang()];
    const sec = (ms: number) => formatNumber(ms / 1000, lang());
    const minutes = (ms: number) => formatNumber(ms / 60_000, lang());
    const p = DEFAULT_POINTS;
    const choices = (list: readonly number[]) =>
      `${list.slice(0, -1).join(", ")} ${tx.labels.or} ${list.at(-1)}`;
    const limits = defaultCatalog.skills.flatMap((s) => s.levels.map((l) => l.timeLimitMs));
    const levels = defaultCatalog.skills.map((s) => s.levels.length);
    const grades = defaultCatalog.skills.flatMap((s) => s.grades);
    const vars: Vars = {
      pause: sec(p.wrongPauseMs),
      base: p.base,
      speed: p.maxSpeedBonus,
      step: p.streakStep,
      maxStreak: p.maxStreakBonus,
      max: p.base + p.maxSpeedBonus + p.maxStreakBonus,
      minLimit: sec(Math.min(...limits)),
      maxLimit: sec(Math.max(...limits)),
      n: WARMUP_QUESTIONS,
      time: sec(CONFIG.sprint.durationMs),
      target: CONFIG.race.target,
      lives: CONFIG.survival.lives,
      players: MAX_PLAYERS,
      count: defaultCatalog.skills.length,
      minLevels: Math.min(...levels),
      maxLevels: Math.max(...levels),
      minGrade: Math.min(...grades),
      maxGrade: Math.max(...grades),
      maxSkills: MAX_SKILLS,
      countdown: sec(COUNTDOWN_MS),
      every: MINIGAME_DEFAULTS.levelEvery,
      codeLength: CODE_LENGTH,
      hours: formatNumber(ROOM_LIFE_MS / 3_600_000, lang()),
      roundMinutes: choices(MINUTES),
      turnSeconds: choices(TURN_SECONDS),
      sprint: gameName("sprint"),
      race: gameName("race"),
      survival: gameName("survival"),
      conquest: gameName("conquest"),
      tricks: gameName("tricks"),
      fortune: gameName("fortune"),
      archipelago: gameName("archipelago"),
      detectives: gameName("detectives"),
    };
    const f = (text: string, more: Vars = {}) => esc(fill(text, { ...vars, ...more }));
    const navName: Record<Section, string> = {
      basics: tx.basics.nav,
      warmup: ui("warmup"),
      sprint: gameName("sprint"),
      race: gameName("race"),
      survival: gameName("survival"),
      points: tx.points.nav,
      fortune: gameName("fortune"),
      archipelago: gameName("archipelago"),
      detectives: gameName("detectives"),
      conquest: gameName("conquest"),
      tricks: gameName("tricks"),
      bingo: gameName("bingo"),
      pinit: gameName("pinit"),
      balance: gameName("balance"),
      pyramid: gameName("pyramid"),
      product4: gameName("product4"),
      tug: gameName("tug"),
      target: gameName("target"),
      nap: gameName("nap"),
      gulp: gameName("gulp"),
      reef: gameName("reef"),
      juggle: gameName("juggle"),
      zoo: gameName("zoo"),
      maths: tx.maths.nav,
      arena: tx.arena.nav,
      progress: tx.progress.nav,
    };
    const head = (id: Section, title: string, tags = "") =>
      `<div class="hhead"><h2 id="h-${id}" tabindex="-1">${esc(title)}</h2>${tags}</div>`;
    const tags = (...kinds: ("solo" | "arena")[]) =>
      `<ul class="tags">${kinds.map((k) => `<li class="tag ${k}">${esc(tx.tags[k])}</li>`).join("")}</ul>`;
    const list = (items: readonly string[], cls: string, more: Vars = {}) =>
      `<ol class="${cls}">${items.map((s) => `<li>${f(s, more)}</li>`).join("")}</ol>`;
    const bullets = (items: readonly string[], more: Vars = {}) =>
      `<ul class="dots">${items.map((s) => `<li>${f(s, more)}</li>`).join("")}</ul>`;

    const basics = `<section class="panel hsec" aria-labelledby="h-basics">${head("basics", tx.basics.title)}<p class="lead">${f(tx.basics.lead)}</p><div class="hgrid"><figure class="hfig"><div class="mock" data-mock aria-hidden="true" inert></div><figcaption>${f(tx.basics.mock)}</figcaption></figure>${list(tx.basics.parts, "steps")}</div><div class="hcols"><div><h3>${esc(tx.basics.answerTitle)}</h3>${bullets(tx.basics.answer)}</div><div><h3>${esc(tx.basics.feedbackTitle)}</h3><ul class="marks"><li class="good">${tickIcon}<span>${f(tx.basics.right)}</span></li><li class="bad">${crossIcon}<span>${f(tx.basics.wrong)}</span></li></ul></div></div></section>`;

    const warmSkills = warmupPool(defaultCatalog).map(skillName).join(", ");
    const game = (
      id: GameSection,
      art: string,
      facts: { time: string; players: string; ends: string; maths: string },
      more: Vars = {},
    ) => {
      const g = tx.games[id];
      const fact = (label: string, value: string) =>
        `<div><dt>${esc(label)}</dt><dd>${f(value, more)}</dd></div>`;
      return `<section class="panel hsec" aria-labelledby="h-${id}">${head(id, navName[id], SOLO_ONLY.includes(id) ? tags("solo") : tags("solo", "arena"))}<p class="lead">${f(g.goal, more)}</p><div class="hgrid"><figure class="hfig">${art}</figure><div><h3>${esc(tx.labels.howTo)}</h3>${list(g.steps, "steps", more)}</div></div><dl class="facts">${fact(tx.labels.time, facts.time)}${fact(tx.labels.players, facts.players)}${fact(tx.labels.ends, facts.ends)}${fact(tx.labels.maths, facts.maths)}</dl><p class="tip"><b>${esc(tx.labels.tip)}:</b> ${f(g.tip, more)}</p></section>`;
    };
    const shared = (
      id: GameSection,
      players: string = tx.where.both,
      maths: string = tx.where.maths,
    ) => ({
      time: tx.games[id].time,
      players,
      ends: tx.games[id].ends,
      maths,
    });
    const table = (id: "conquest" | "tricks") =>
      fill(tx.where.table, { min: TABLE_SIZES(id).min, max: TABLE_SIZES(id).max });
    const seconds = (ms: number) => ui("seconds", { n: sec(ms) });
    const games = [
      game("warmup", warmupArt(fill(tx.games.warmup.art, vars), WARMUP_QUESTIONS), {
        ...tx.games.warmup,
        maths: warmSkills,
      }),
      game(
        "sprint",
        sprintArt(
          fill(tx.games.sprint.art, vars),
          formatClock(CONFIG.sprint.durationMs * MOCK_LEFT),
          [0, 1, 2].map((s) => quick(s).total),
          seconds(p.wrongPauseMs),
        ),
        shared("sprint"),
      ),
      game("race", raceArt(fill(tx.games.race.art, vars), 7, CONFIG.race.target), shared("race"), {
        minutes: minutes(CONFIG.race.durationMs),
      }),
      game(
        "survival",
        survivalArt(
          fill(tx.games.survival.art, vars),
          CONFIG.survival.lives,
          MINIGAME_DEFAULTS.levelEvery,
        ),
        shared("survival"),
        {
          minutes: minutes(CONFIG.survival.durationMs),
        },
      ),
      game("fortune", fortuneArt(tx.games.fortune.art, FORTUNE_STAKES), shared("fortune")),
      game("archipelago", archipelagoArt(tx.games.archipelago.art), shared("archipelago")),
      game(
        "detectives",
        detectivesArt(tx.games.detectives.art, [4, 0, 7, 1, 9, 3]),
        shared("detectives", tx.where.both, skillName("expr.target")),
      ),
      game("conquest", conquestArt(tx.games.conquest.art), shared("conquest", table("conquest"))),
      game(
        "tricks",
        tricksArt(tx.games.tricks.art, [42, 56, 63]),
        shared("tricks", table("tricks"), skillName("expr.target")),
      ),
      game(
        "bingo",
        bingoArt(tx.games.bingo.art, [12, 7, 30, 18, 9, 24, 15, 40, 6, 21, 36, 11, 27, 8, 16, 45]),
        shared("bingo", tx.where.solo, tx.where.mine),
      ),
      game(
        "pinit",
        pinitArt(tx.games.pinit.art, 100, 70, 72, 3),
        shared("pinit", tx.where.both, tx.games.pinit.maths),
        { minutes: minutes(CONFIG.pinit.durationMs) },
      ),
      game(
        "balance",
        balanceArt(tx.games.balance.art),
        shared("balance", tx.where.both, tx.games.balance.maths),
        { minutes: minutes(CONFIG.balance.durationMs) },
      ),
      game(
        "pyramid",
        pyramidArt(tx.games.pyramid.art, [[17], [8, null], [3, 5, 4]]),
        shared("pyramid", tx.where.both, tx.games.pyramid.maths),
        { minutes: minutes(CONFIG.pyramid.durationMs) },
      ),
      game(
        "product4",
        product4Art(tx.games.product4.art, [6, 7]),
        shared("product4", tx.where.pair, tx.games.product4.maths),
        { minutes: minutes(CONFIG.product4.durationMs) },
      ),
      game("tug", tugArt(tx.games.tug.art), shared("tug", tx.where.teams), {
        minutes: minutes(TUG_BELL_MS),
        notches: TUG_NOTCHES,
      }),
      game(
        "target",
        targetArt(tx.games.target.art, [7, 25, 5, 3, 2], "×+−+", 179),
        shared("target", tx.where.both, tx.games.target.maths),
        { minutes: minutes(CONFIG.target.durationMs) },
      ),
      game("nap", napArt(tx.games.nap.art), shared("nap", tx.where.both, tx.games.nap.maths), {
        minutes: minutes(CONFIG.nap.durationMs),
      }),
      game("gulp", gulpArt(tx.games.gulp.art), shared("gulp", tx.where.both, tx.games.gulp.maths), {
        minutes: minutes(CONFIG.gulp.durationMs),
      }),
      game("reef", reefArt(tx.games.reef.art), shared("reef", tx.where.both, tx.games.reef.maths), {
        minutes: minutes(CONFIG.reef.durationMs),
      }),
      game(
        "juggle",
        juggleArt(tx.games.juggle.art),
        shared("juggle", tx.where.both, tx.games.juggle.maths),
        { minutes: minutes(CONFIG.juggle.durationMs) },
      ),
      game(
        "zoo",
        zooArt(tx.games.zoo.art, 4, 10),
        shared("zoo", tx.where.both, tx.games.zoo.maths),
        {
          minutes: minutes(CONFIG.zoo.durationMs),
        },
      ),
    ].join("");

    const columns = 2 + Math.ceil(p.maxStreakBonus / p.streakStep);
    const streakBars = Array.from({ length: columns }, (_, i) => {
      const bonus = quick(i).streakBonus;
      return `<li><b>${bonus > 0 ? `+${bonus}` : "0"}</b><span class="col" style="--bonus:${Math.round((bonus / p.maxStreakBonus) * 100)}%"></span><small>${i + 1}${i === columns - 1 ? "+" : ""}</small></li>`;
    }).join("");
    const seg = (cls: string, value: number, text: string) =>
      `<span class="seg ${cls}" style="flex-grow:${value}">${text}</span>`;
    const points = `<section class="panel hsec" aria-labelledby="h-points">${head("points", tx.points.title)}<p class="lead">${f(tx.points.lead)}</p><figure class="hfig wide"><div class="pbar" role="img" aria-label="${f(tx.points.bar)}">${seg("brand", p.base, String(p.base))}${seg("sun", p.maxSpeedBonus, `+${p.maxSpeedBonus}`)}${seg("yes", p.maxStreakBonus, `+${p.maxStreakBonus}`)}</div><ul class="plegend" aria-hidden="true"><li><i class="brand"></i>${esc(tx.points.base)}</li><li><i class="sun"></i>${esc(tx.points.speed)}</li><li><i class="yes"></i>${esc(tx.points.streak)}</li></ul></figure><div class="hcols"><div><h3>${esc(tx.points.speed)}</h3><p>${f(tx.points.speedText)}</p></div><div><h3>${esc(tx.points.streak)}</h3><p>${f(tx.points.streakText)}</p><figure class="schart" aria-hidden="true"><ol>${streakBars}</ol><figcaption>${esc(tx.points.inARow)}</figcaption></figure></div></div><p>${f(tx.points.results)}</p></section>`;

    const warm = new Set(warmupPool(defaultCatalog));
    const gradeText = (g: readonly number[]) => {
      const from = Math.min(...g);
      const to = Math.max(...g);
      return from === to ? fill(tx.maths.grade, { n: from }) : fill(tx.maths.grades, { from, to });
    };
    const chip = (s: SkillSpec) =>
      `<li class="skill${warm.has(s.id) ? " warm" : ""}"><span>${esc(skillName(s.id))}</span><small>${esc(gradeText(s.grades))}</small><span class="lv" role="img" aria-label="${f(tx.maths.levels, { n: s.levels.length })}">${"<i></i>".repeat(s.levels.length)}</span>${warm.has(s.id) ? `<small>${esc(tx.maths.warmup)}</small>` : ""}</li>`;
    const opensAfter = (s: SkillSpec) => {
      const names = s.prerequisites.map(skillName);
      if (names.length === 0) return "";
      const text =
        names.length === 1
          ? fill(tx.maths.after, { skill: names[0] as string })
          : fill(tx.maths.afterBoth, {
              a: names.slice(0, -1).join(", "),
              b: names.at(-1) as string,
            });
      return `<p class="after">${esc(text)}</p>`;
    };
    const { paths, alone } = mathsPaths(defaultCatalog.skills);
    const maths = `<section class="panel hsec" aria-labelledby="h-maths">${head("maths", tx.maths.title)}<p class="lead">${f(tx.maths.lead)}</p>${bullets(tx.maths.how)}<h3>${esc(tx.maths.paths)}</h3><div class="paths">${paths.map((path) => `<div class="path">${opensAfter(path[0] as SkillSpec)}<ol class="chain">${path.map(chip).join("")}</ol></div>`).join("")}</div><h3>${esc(tx.maths.start)}</h3><ul class="chain loose">${alone.map(chip).join("")}</ul></section>`;

    const arts = arenaArts(tx.arena.arts.map((a) => fill(a, vars)));
    const defs = (rows: [string, string][]) =>
      `<dl class="defs">${rows.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${f(d)}</dd></div>`).join("")}</dl>`;
    const arena = `<section class="panel hsec" aria-labelledby="h-arena">${head("arena", tx.arena.title, tags("arena"))}<p class="lead">${f(tx.arena.lead)}</p><ol class="flow">${tx.arena.steps.map((s, i) => `<li><figure class="hfig">${arts[i] ?? ""}</figure><p>${f(s)}</p></li>`).join("")}</ol><div class="hcols"><div><h3>${esc(tx.arena.modesTitle)}</h3>${defs(
      [
        [modeName("own-level"), tx.arena.ownLevel],
        [modeName("same-questions"), tx.arena.same],
      ],
    )}</div><div><h3>${f(tx.arena.awardsTitle)}</h3>${defs([
      [ui("bestStreak"), tx.arena.bestStreak],
      [ui("fastest"), tx.arena.fastest],
      [ui("improved"), tx.arena.improved],
    ])}</div></div><h3>${esc(tx.arena.rulesTitle)}</h3>${bullets(tx.arena.rules)}<h3>${esc(tx.arena.teamsTitle)}</h3>${bullets(tx.arena.teams)}</section>`;

    const progress = `<section class="panel hsec" aria-labelledby="h-progress">${head("progress", tx.progress.title)}<p>${f(tx.progress.text)}</p></section>`;

    const nav = `<nav class="toc" aria-label="${esc(tx.contents)}"><ul>${SECTIONS.map((s) => `<li><button class="btn" type="button" data-act="jump" data-to="${s}" data-fid="to-${s}">${esc(navName[s])}</button></li>`).join("")}</ul></nav>`;
    render(
      ctx.root,
      `<div class="help"><div class="hintro stack"><div class="row between"><h1>${esc(tx.title)}</h1><button class="btn" type="button" data-act="back" data-fid="back-top">${esc(ui("back"))}</button></div><p class="lead">${esc(tx.lead)}</p>${nav}</div>${basics}${games}${points}${maths}${arena}${progress}<button class="btn primary big" type="button" data-act="back" data-fid="back-end">${esc(ui("back"))}</button></div>`,
    );
    mock();
  }

  /** The real play screen, frozen in the middle of a Sprint with the kid's own sticker and name. */
  function mock(): void {
    const holder = ctx.root.querySelector<HTMLElement>("[data-mock]");
    if (!holder) return;
    const me = ctx.me();
    const sprint = CONFIG.sprint.durationMs;
    const score = [0, 1, 2, 3, 4].reduce((n, s) => n + quick(s).total, 0);
    new PlayView(holder, { answer() {}, announce() {} }).sync({
      gameId: "sprint",
      name: me.nickname,
      avatar: me.avatar,
      seat: avatarSeat(me.avatar),
      stage: "play",
      startsAt: 0,
      endsAt: Date.now() + sprint * MOCK_LEFT,
      durationMs: sprint,
      question: SAMPLE,
      answered: 5,
      lastRight: true,
      lastPoints: 0,
      score,
      unit: "points",
      pending: false,
      streak: 5,
      right: 5,
      target: CONFIG.race.target,
      lives: null,
      livesMax: CONFIG.survival.lives,
      pausedUntil: 0,
      rank: null,
      waitKey: "roundOver",
      warmup: null,
    });
  }

  // An address of its own, so the browser's Back leaves the guide and not the site.
  if (!location.hash.startsWith("#/help")) {
    // Back returns to Home even where an invitation's address still stood.
    history.replaceState(null, "", location.pathname + location.search);
    history.pushState(1, "", "#/help");
  }
  // The section being read, and how far into it: turning a phone changes every section's height.
  let read: [HTMLElement, number] | undefined;
  const note = () => {
    const at = [...ctx.root.querySelectorAll<HTMLElement>(".hsec")]
      .reverse()
      .find((s) => s.getBoundingClientRect().top < innerHeight / 3);
    read = at && [at, at.getBoundingClientRect().top / at.offsetHeight];
    // A reload or Forward comes back here. Written only on a new section: Safari caps how often an address changes.
    const hash = `#/help/${at?.getAttribute("aria-labelledby")?.slice(2) ?? ""}`;
    if (location.hash !== hash) history.replaceState(history.state, "", hash);
  };
  const keep = () => {
    if (read) scrollBy(0, read[0].getBoundingClientRect().top - read[1] * read[0].offsetHeight);
  };
  const left = () => {
    if (!location.hash.startsWith("#/help")) ctx.go(back);
  };
  addEventListener("scroll", note);
  addEventListener("resize", keep);
  addEventListener("hashchange", left);
  // After the page has drawn the screen and scrolled to its top.
  const [, , from] = location.hash.split("/");
  if (from) queueMicrotask(() => ctx.root.querySelector(`#h-${from}`)?.scrollIntoView());

  return {
    render: draw,
    act(name, el) {
      // Only the entry pushed above has a state to step back from.
      if (name === "back") history.state ? history.back() : ctx.go(back);
      else if (name === "jump") {
        const heading = ctx.root.querySelector<HTMLElement>(`#h-${el.dataset.to}`);
        if (!heading) return;
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        heading.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
        heading.focus({ preventScroll: true });
      }
    },
    destroy() {
      removeEventListener("scroll", note);
      removeEventListener("resize", keep);
      removeEventListener("hashchange", left);
      if (location.hash.startsWith("#/help"))
        history.replaceState(null, "", location.pathname + location.search);
    },
  };
}
