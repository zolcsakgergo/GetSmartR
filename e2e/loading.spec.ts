import { type Browser, expect, type Page, type Route, test } from "@playwright/test";
import { playGame } from "./support/picker.ts";
import { open } from "./support/screens.ts";

// The approved loading plan: one panel wherever a download holds the screen, with honest slow and failed states,
// the chosen game fetched ahead, and one class countdown once the racers' pages can play.

const SOLO = /\/assets\/practice-(?!table)[^/]+\.js$/;
/** Both of Gulp's chunks: what a child plays with and what the big screen draws. */
const GULP = /\/assets\/gulp-[^/]+\.js$/;

/** Keeps matching requests waiting until `release`, and counts them. */
async function hold(page: Page, url: RegExp) {
  const held: Route[] = [];
  let open = false;
  const seen: string[] = [];
  await page.route(url, (route) => {
    seen.push(route.request().url());
    if (open) return route.continue();
    held.push(route);
  });
  return {
    seen,
    release: async () => {
      open = true;
      for (const route of held.splice(0)) await route.continue();
    },
  };
}

const panel = (page: Page) => page.locator(".loading");
const solo = (page: Page) => page.locator('[data-game="sprint"] [data-act=useGame]');

async function home(browser: Browser, opts: { clock?: boolean } = {}) {
  const device = await open(browser, { width: 390, height: 664, ...opts });
  await device.page.waitForLoadState("networkidle");
  return device;
}

test("a download that lands at once shows no panel", async ({ browser }) => {
  const { page, context } = await home(browser);
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector(".loading")) document.body.dataset.flashed = "yes";
    }).observe(document.body, { subtree: true, childList: true });
  });
  await solo(page).click();
  await expect(page.locator("[data-act=warmup]")).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-flashed", "yes");
  await context.close();
});

test("a slow download says so, stops after 15 s and opens on another try, in either language", async ({
  browser,
}) => {
  const { page, context } = await home(browser, { clock: true });
  const code = await hold(page, SOLO);
  await solo(page).click();
  await page.clock.runFor(300);
  await expect(panel(page)).toContainText("Getting it ready");
  await expect(page.locator("[data-retry]")).toBeHidden();
  await expect(page.locator("[data-back]")).toBeFocused();
  await expect(page.getByRole("status")).toHaveText("Getting it ready…");

  await page.clock.runFor(5000);
  await expect(page.getByText("It is taking longer than usual.").first()).toBeVisible();
  await expect(page.locator("[data-retry]")).toBeVisible();

  await page.locator('[data-lang="hu"]').click();
  await expect(panel(page).getByRole("button", { name: "Újra", exact: true })).toBeVisible();
  expect(code.seen).toHaveLength(1);

  await page.clock.runFor(10_000);
  await expect(page.getByRole("alert")).toContainText("Nem érkezett meg.");
  await expect(page.locator("[data-back]")).toBeVisible();

  await page.locator("[data-retry]").click();
  await code.release();
  await expect(page.locator("[data-act=warmup]")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await context.close();
});

test("a refused download says so at once, and another try asks for it again", async ({
  browser,
}) => {
  const { page, context } = await home(browser);
  let asked = 0;
  await page.route(SOLO, (route) => (asked++ ? route.continue() : route.abort()));
  await solo(page).click();
  await expect(page.getByRole("alert")).toContainText("It did not arrive. Check your connection.");
  await page.locator("[data-retry]").click();
  await expect(page.locator("[data-act=warmup]")).toBeVisible();
  expect(asked).toBe(2);
  await context.close();
});

test("Back leaves a wait, and what arrives later changes nothing", async ({ browser }) => {
  const { page, context } = await home(browser);
  const code = await hold(page, SOLO);
  await solo(page).click();
  await page.locator(".loading [data-back]").click();
  await expect(solo(page)).toBeFocused();
  const landed = page.waitForResponse(SOLO);
  await code.release();
  await landed;
  await page.waitForTimeout(500);
  await expect(page.locator(".home")).toBeVisible();
  await expect(page.locator("[data-act=warmup]")).toHaveCount(0);
  await context.close();
});

test("before the app arrives the page says so and offers a reload", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route(/\/assets\/index-[^/]+\.js$/, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("#app")).toContainText("loading… · betöltés…");
  await expect(page.getByRole("link", { name: "Reload / Újratöltés" })).toBeVisible();
  await context.close();
});

test("a phone's Home fetches only the pictures of cards near the screen", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 664 } });
  const page = await context.newPage();
  const cards = new Set<string>();
  page.on("request", (r) => {
    if (r.url().endsWith("-card.webp")) cards.add(new URL(r.url()).pathname);
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  // Home holds six painted cards side by side, and a phone shows one.
  expect(cards.size).toBeLessThan(6);
  await context.close();
});

/** A teacher and two children in one arena, all let in. `before` sets a child's page up ahead of the join. */
async function classOfTwo(
  browser: Browser,
  before: { a?: (page: Page) => unknown; b?: (page: Page) => unknown } = {},
  teacherBefore?: (page: Page) => unknown,
) {
  const teacher = await open(browser, { width: 1280, height: 800, clipboard: true });
  await teacherBefore?.(teacher.page);
  await teacher.page.locator("[data-act=host]").click();
  await teacher.page.locator("[data-act=copy]").click();
  const hash = new URL(await teacher.page.evaluate(() => navigator.clipboard.readText())).hash;
  const child = async (set?: (page: Page) => unknown) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 664 } });
    const page = await context.newPage();
    // The pictures are decoration: a game has to start and play without any.
    await page.route(/\.webp$/, (route) => route.abort());
    await set?.(page);
    await page.goto(`/${hash}`);
    await page.locator("[data-act=knock]").click();
    return { context, page };
  };
  const a = await child(before.a);
  const b = await child(before.b);
  await expect(teacher.page.locator("[data-act=admit]")).toHaveCount(2);
  await teacher.page.locator("[data-act=admitAll]").click();
  const close = async () => {
    for (const d of [a, b, teacher]) await d.context.close();
  };
  return { teacher: teacher.page, a: a.page, b: b.page, close };
}

async function choose(teacher: Page, game: string) {
  await teacher.locator("[data-act=changeGame]").click();
  await playGame(teacher, game);
  await teacher.locator("[data-v=same-questions]").click();
}

/** The line under Start: the live region says the same words, a moment apart. */
const hint = (teacher: Page, n: string) =>
  teacher.locator(".startbox").getByText(`Waiting for players: ${n} ready`);
const start = (teacher: Page) => teacher.locator("[data-act=start]").click();
const playing = (child: Page) => child.locator(".gulp canvas");

test("the countdown waits until both children can play, and starts them together", async ({
  browser,
}) => {
  let slow: Awaited<ReturnType<typeof hold>> | undefined;
  const room = await classOfTwo(browser, {
    b: async (page) => {
      slow = await hold(page, GULP);
    },
  });
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await expect(hint(room.teacher, "1/2")).toBeVisible();
  await expect(room.a.getByRole("heading", { name: "Waiting for players" })).toBeVisible();
  // Longer than the countdown: nothing may have begun.
  await room.a.waitForTimeout(4000);
  await expect(playing(room.a)).toHaveCount(0);
  await slow?.release();
  await expect(playing(room.a)).toBeVisible({ timeout: 10_000 });
  await expect(playing(room.b)).toBeVisible({ timeout: 2000 });
  await room.close();
});

test("the teacher may start without a child whose download keeps failing", async ({ browser }) => {
  const room = await classOfTwo(browser, {
    b: (page) => page.route(GULP, (route) => route.abort()),
  });
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await expect(room.b.getByRole("alert")).toContainText("It did not arrive.");
  await room.teacher.locator("[data-act=without]").click({ timeout: 10_000 });
  await expect(playing(room.a)).toBeVisible({ timeout: 10_000 });
  await expect(playing(room.b)).toHaveCount(0);
  await expect(room.b.locator("#view")).toContainText("A round is running.");
  await room.close();
});

test("a cancelled start is forgotten, and a child who reloads is waited for again", async ({
  browser,
}) => {
  const slow: Awaited<ReturnType<typeof hold>>[] = [];
  const delay = async (page: Page) => {
    slow.push(await hold(page, GULP));
  };
  const room = await classOfTwo(browser, { a: delay, b: delay });
  const waiting = (n: string) => hint(room.teacher, n);
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await expect(waiting("0/2")).toBeVisible();
  await room.teacher.locator("[data-act=unhold]").click();
  await expect(room.teacher.locator("[data-act=start]")).toBeEnabled();

  await start(room.teacher);
  await expect(waiting("0/2")).toBeVisible();
  await room.b.reload();
  await expect(waiting("0/1")).toBeVisible();
  // The tab's way back to its seat, which asks the teacher's page for the game again.
  await room.b.locator(".resume").click();
  await expect(waiting("0/2")).toBeVisible();
  await slow[0]?.release();
  await expect(waiting("1/2")).toBeVisible();
  await expect(playing(room.a)).toHaveCount(0);
  await slow[1]?.release();
  await expect(playing(room.a)).toBeVisible({ timeout: 10_000 });
  await expect(playing(room.b)).toBeVisible({ timeout: 2000 });
  await room.close();
});

test("choosing a game fetches it ahead, except on a device that saves data", async ({
  browser,
}) => {
  const asked = { teacher: [] as string[], a: [] as string[], b: [] as string[] };
  const log = (into: string[]) => (page: Page) => {
    page.on("request", (r) => {
      if (GULP.test(r.url())) into.push(r.url());
    });
  };
  const room = await classOfTwo(
    browser,
    {
      a: log(asked.a),
      b: async (page) => {
        await page.addInitScript(() =>
          Object.defineProperty(navigator, "connection", { value: { saveData: true } }),
        );
        log(asked.b)(page);
      },
    },
    log(asked.teacher),
  );
  await choose(room.teacher, "gulp");
  await expect.poll(() => asked.a.length).toBeGreaterThan(0);
  await expect.poll(() => asked.teacher.length).toBeGreaterThan(0);
  expect(asked.b).toEqual([]);
  await start(room.teacher);
  await expect(playing(room.b)).toBeVisible({ timeout: 10_000 });
  await room.close();
});

test("a big screen that cannot load holds no child back", async ({ browser }) => {
  const room = await classOfTwo(browser, {}, (page) =>
    // Only the screen's chunk: the one beside it runs the round itself.
    page.route(GULP, async (route) => {
      const response = await route.fetch();
      if ((await response.text()).includes("./class-")) await route.abort();
      else await route.fulfill({ response });
    }),
  );
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await expect(playing(room.a)).toBeVisible({ timeout: 10_000 });
  await expect(playing(room.b)).toBeVisible();
  await expect(room.teacher.locator("[data-bind=clock]")).toBeVisible();
  await room.close();
});

test("How to play, reloaded, shows the panel while its guide is on the way", async ({
  browser,
}) => {
  const { page, context } = await home(browser);
  await page.locator("[data-act=help]").click();
  await expect(page).toHaveURL(/#\/help/);
  const guide = await hold(page, /\/assets\/help-[^/]+\.js$/);
  await page.reload();
  await expect(panel(page)).toContainText("Getting it ready");
  await guide.release();
  await expect(page.locator(".hsec").first()).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await context.close();
});

test("a phone in class fetches Tug's smaller sheet of animals", async ({ browser }) => {
  const asked: string[] = [];
  const room = await classOfTwo(browser, {
    a: (page) => {
      page.on("request", (r) => {
        if (/teams[^/]*\.webp$/.test(r.url())) asked.push(new URL(r.url()).pathname);
      });
    },
  });
  await choose(room.teacher, "tug");
  await expect.poll(() => asked).toContain("/sea/zoo/teams-s.webp");
  expect(asked).not.toContain("/sea/zoo/teams.webp");
  await room.close();
});
