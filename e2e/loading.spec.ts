import { type Browser, expect, type Page, type Route, test, webkit } from "@playwright/test";
import { choose as pick, playGame, toHome } from "./support/picker.ts";
import { open, respond, solve } from "./support/screens.ts";
import { play } from "./support/zoo.ts";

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
  const { page, context } = await home(browser, { clock: true });
  const code = await hold(page, SOLO);
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector(".loading")) document.body.dataset.flashed = "yes";
    }).observe(document.body, { subtree: true, childList: true });
  });
  await page.clock.pauseAt(Date.now() + 1000);
  await solo(page).click();
  await expect.poll(() => code.seen.length).toBeGreaterThan(0);
  await page.clock.runFor(80);
  await code.release();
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
  // The page under the panel is hidden, so the keyboard's way to the content leads to the panel.
  await page.locator(".skip").press("Enter");
  await expect(panel(page)).toBeFocused();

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

for (const engine of ["Chromium", "WebKit"])
  test(`a refused download says so at once, and another try asks for it again, by keyboard in ${engine}`, async ({
    browser,
  }) => {
    const other = engine === "WebKit" ? await webkit.launch() : undefined;
    const { page, context } = await home(other ?? browser);
    let asked = 0;
    await page.route(SOLO, (route) => (asked++ ? route.continue() : route.abort()));
    await solo(page).press("Enter");
    await expect(page.getByRole("alert")).toContainText(
      "It did not arrive. Check your connection.",
    );
    await page.locator("[data-retry]").press("Enter");
    await expect(page.locator("[data-act=warmup]")).toBeVisible();
    expect(asked).toBe(2);
    await context.close();
    await other?.close();
  });

test("a page whose build has been replaced says it was updated", async ({ browser }) => {
  const { page, context } = await home(browser);
  await page.route(SOLO, (route) => route.abort());
  await page.route(/\/assets\/index-[^/]+\.js$/, (route) =>
    route.request().method() === "HEAD" ? route.fulfill({ status: 404 }) : route.continue(),
  );
  await solo(page).click();
  await expect(page.getByRole("alert")).toContainText("GetSmartR has been updated.");
  await expect(page.locator("[data-reload]")).toBeVisible();
  await context.close();
});

test("a table game whose screen is refused opens on another try", async ({ browser }) => {
  const { page, context } = await home(browser);
  // Past the warm-up, which a new tab gets before any game.
  await toHome(page);
  let down = true;
  await page.route(/\/assets\/screen-fortune-[^/]+\.js$/, (route) =>
    down ? route.abort() : route.continue(),
  );
  await playGame(page, "fortune");
  await expect(page.getByRole("alert")).toContainText("It did not arrive.");
  down = false;
  await page.locator("[data-retry]").click();
  await expect(page.getByRole("heading", { name: "How much do you risk?" })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await context.close();
});

test("a code corrected while the page fetches does not knock with the old one", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.clock.install();
  const play = await hold(page, /\/assets\/play-[^/]+\.js$/);
  let knocks = 0;
  page.on("websocket", () => knocks++);
  await page.goto("/#/join");
  await page.locator("[data-code]").fill("ABCDEF");
  // With the page's clock held, the panel has not yet covered the code when it is corrected.
  await page.clock.pauseAt(Date.now() + 1000);
  await page.locator("[data-act=knock]").click();
  await page.locator("[data-code]").fill("ABCDE");
  await expect(page.locator("[data-code]")).toHaveValue("ABCDE");
  await page.clock.resume();
  const landed = page.waitForResponse(/\/assets\/play-/);
  await play.release();
  await landed;
  await page.waitForTimeout(500);
  expect(knocks).toBe(0);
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

// The browser's own Back leaves How to play's wait as the panel's Back does.
test("going back in the browser leaves the wait for How to play", async ({ browser }) => {
  const { page, context } = await home(browser);
  await page.locator("[data-act=help]").click();
  await expect(page).toHaveURL(/#\/help/);
  await expect(page.locator(".hsec").first()).toBeVisible();
  await page.goBack();
  await expect(page.locator(".home")).toBeVisible();
  // A new document has no guide yet, so the browser's Forward waits for it with Home still behind the panel.
  await page.reload();
  const guide = await hold(page, /\/assets\/help-[^/]+\.js$/);
  await page.goForward();
  await expect(panel(page)).toBeVisible();
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".home")).toBeVisible();
  // Reloaded on the guide's address there is no screen behind the panel, and back still has to draw Home.
  await page.goForward();
  await page.reload();
  await expect(panel(page)).toBeVisible();
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".home")).toBeVisible();
  const landed = page.waitForResponse(/\/assets\/help-/);
  await guide.release();
  await landed;
  await page.waitForTimeout(500);
  await expect(page.locator(".home")).toBeVisible();
  await expect(page.locator(".hsec")).toHaveCount(0);
  await context.close();
});

const STYLESHEET = /\/assets\/[^/]+\.css$/;

test("before the app arrives the page says so and offers a reload", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route(/\/assets\/index-[^/]+\.js$/, (route) => route.abort());
  await page.route(STYLESHEET, () => {});
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator("#app")).toContainText("GetSmartR: loading…");
  await expect(page.locator("#app")).not.toContainText("betöltés");
  await expect(page.getByRole("link", { name: "Reload", exact: true })).toBeVisible();
  await context.close();
});

test("before the app arrives a Hungarian browser reads Hungarian, and Reload keeps the invitation", async ({
  browser,
}) => {
  const context = await browser.newContext({ locale: "hu-HU" });
  const page = await context.newPage();
  await page.route(/\/assets\/index-[^/]+\.js$/, (route) => route.abort());
  await page.route(STYLESHEET, () => {});
  await page.goto("/#/join/ABCDEF", { waitUntil: "commit" });
  await expect(page.locator("#app")).toContainText("GetSmartR: betöltés…");
  // The held stylesheet keeps the page from ever finishing its load; the new document is the reload.
  const again = page.waitForRequest((r) => r.isNavigationRequest());
  await page.getByRole("link", { name: "Újratöltés" }).click();
  await again;
  expect(new URL(page.url()).hash).toBe("#/join/ABCDEF");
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
  // A card brought forward gets its picture.
  await pick(page, "gulp");
  await expect.poll(() => [...cards]).toContain("/sea/gulp-card.webp");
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

/** A child's first input on Gulp: a fish taken, and told back to them. `right` takes one that makes the goal. */
async function take(page: Page, right = false) {
  const water = (await page.locator(".sea canvas").boundingBox()) as { x: number; width: number };
  // A fish swims in from a side, so the first one well on the water is taken.
  await expect
    .poll(async () => {
      for (const fish of await page.locator(".gulp-fish button").all()) {
        const box = await fish.boundingBox();
        const x = box ? box.x + box.width / 2 : 0;
        const goal = Number(/\d+/.exec(await page.locator(".gulp-goal b").innerText())?.[0]);
        if (right && solve(`${await fish.textContent()} = ?`) !== goal) continue;
        if (box && x > water.x + 20 && x < water.x + water.width - 20) {
          await page.mouse.click(x, box.y + box.height / 2);
          return true;
        }
      }
      return false;
    })
    .toBe(true);
  await expect(page.locator(".sea-stage p.sr")).toContainText("=");
}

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
  await expect(room.teacher.locator("[data-act=start]")).toHaveCount(0);
  await slow?.release();
  const count = (child: Page) => child.locator(".sea-over");
  await Promise.all(
    [room.a, room.b].map(async (page) => {
      await expect(count(page)).toBeVisible();
      await expect(count(page)).toHaveText("3");
    }),
  );
  await Promise.all(
    [room.a, room.b].map((page) => expect(playing(page)).toBeVisible({ timeout: 10_000 })),
  );
  // The first input each can give, at the same time.
  await Promise.all([room.a, room.b].map((page) => take(page)));
  await room.close();
});

test("the teacher may start without a child whose download keeps failing", async ({ browser }) => {
  const room = await classOfTwo(browser, {
    b: (page) => page.route(GULP, (route) => route.abort()),
  });
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await expect(room.b.getByRole("alert")).toContainText("It did not arrive.");
  await expect(room.teacher.locator("[data-act=without]")).toBeVisible({ timeout: 10_000 });
  // A page that said it is still fetching is not told to reload from the teacher's screen.
  await expect(room.teacher.locator(".startbox")).not.toContainText("try a reload");
  await room.teacher.locator("[data-act=without]").click();
  await expect(playing(room.a)).toBeVisible({ timeout: 10_000 });
  await expect(playing(room.b)).toHaveCount(0);
  await expect(panel(room.b)).toHaveCount(0);
  await expect(room.b.locator("#view")).toBeVisible();
  await expect(room.b.locator("#view")).toContainText("A round is running.");
  // The child left out is in the next round, once their page can play it.
  await room.b.unroute(GULP);
  await room.teacher
    .locator(".sea-class")
    .getByRole("button", { name: "Back to the page" })
    .click();
  await room.teacher.locator("[data-act=stop]").click();
  await room.teacher
    .locator("dialog[open]")
    .getByRole("button", { name: "Stop the round" })
    .click();
  await room.teacher.locator("[data-act=again]").click();
  await room.teacher.locator("[data-v=same-questions]").click();
  await start(room.teacher);
  await expect(playing(room.b)).toBeVisible({ timeout: 10_000 });
  await take(room.b);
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
  await expect(panel(room.a)).toBeVisible();
  await room.teacher.locator("[data-act=unhold]").click();
  await expect(room.teacher.locator("[data-act=start]")).toBeEnabled();
  await expect(panel(room.a)).toHaveCount(0);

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

test("Back from a child's wait keeps the seat, and the way back waits with the class", async ({
  browser,
}) => {
  const slow: Awaited<ReturnType<typeof hold>>[] = [];
  const delay = async (page: Page) => {
    slow.push(await hold(page, GULP));
  };
  const room = await classOfTwo(browser, { a: delay, b: delay });
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await expect(hint(room.teacher, "0/2")).toBeVisible();
  await room.b.locator(".loading [data-back]").click();
  // Away, the child is not waited for, and their seat stays.
  await expect(hint(room.teacher, "0/1")).toBeVisible();
  await room.b.locator(".resume").click();
  await expect(hint(room.teacher, "0/2")).toBeVisible();
  await expect(panel(room.b)).toBeVisible();
  for (const held of slow) await held.release();
  await expect(playing(room.b)).toBeVisible({ timeout: 10_000 });
  await room.close();
});

test("a teacher coming back waits for the saved game before the arena reopens", async ({
  browser,
}) => {
  const room = await classOfTwo(browser);
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await expect(playing(room.a)).toBeVisible({ timeout: 10_000 });
  const driver = await hold(room.teacher, GULP);
  await room.teacher.reload();
  // The reloaded tab opens on Home, which offers the way back.
  await room.teacher.locator(".resume").click();
  await expect(panel(room.teacher).getByRole("heading")).toHaveText("Big Gulp", {
    useInnerText: true,
  });
  await expect(room.teacher.locator(".loading [data-back]")).toBeVisible();
  await driver.release();
  await expect(room.teacher.locator("[data-bind=clock]")).toBeVisible();
  await expect(panel(room.teacher)).toHaveCount(0);
  await room.close();
});

test("Zoo Escape alone waits for its race rules behind the same panel", async ({ browser }) => {
  const { page, context } = await home(browser);
  await toHome(page);
  const driver = await hold(page, /\/assets\/zoo-(?!solo)[^/]+\.js$/);
  await playGame(page, "zoo");
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toContainText("Getting it ready");
  await driver.release();
  await expect(page.locator(".zoo-mini")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await context.close();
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
  // The teacher's page needs both before a start: the rules it runs the round with and the class screen.
  await expect.poll(() => new Set(asked.teacher).size).toBe(2);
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
  // The standings stand where the big screen would have.
  const standings = room.teacher.locator(".bgrid .everyone, .bgrid section").first();
  await expect(standings.locator("li")).not.toHaveCount(0);
  await expect(standings).not.toContainText("1 point");
  await take(room.a, true);
  await expect(standings).toContainText("1 point");
  await expect(room.teacher.locator(".sea-class")).toHaveCount(0);
  await room.close();
});

test("a knockout waits for both racers, and cannot run with only one", async ({ browser }) => {
  const room = await classOfTwo(browser, {
    b: (page) => page.route(/\/assets\/zoo-(?!solo)[^/]+\.js$/, (route) => route.abort()),
  });
  await choose(room.teacher, "zoo");
  await room.teacher.getByRole("button", { name: "Knockout" }).click();
  await start(room.teacher);
  await expect(hint(room.teacher, "1/2")).toBeVisible();
  await expect(room.teacher.locator("[data-act=without]")).toBeDisabled({ timeout: 10_000 });
  await expect(room.teacher.locator(".startbox")).toContainText("Let in more players to start.");
  await expect(room.a.locator(".zoo-hud")).toHaveCount(0);
  await room.close();
});

test("a teacher's own slow download can be left, and Start offered again", async ({ browser }) => {
  let mine: Awaited<ReturnType<typeof hold>> | undefined;
  const room = await classOfTwo(browser, {}, async (page) => {
    mine = await hold(page, GULP);
  });
  await choose(room.teacher, "gulp");
  await room.teacher.locator("[data-act=start]").press("Enter");
  await expect(panel(room.teacher).getByRole("heading")).toHaveText("Big Gulp", {
    useInnerText: true,
  });
  await room.teacher.locator(".loading [data-back]").press("Enter");
  await expect(room.teacher.locator("[data-act=start]")).toBeFocused();
  await mine?.release();
  await expect(playing(room.a)).toHaveCount(0);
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
  await expect(panel(page).getByRole("heading")).toHaveText("How to play", { useInnerText: true });
  await expect(panel(page)).toContainText("Getting it ready");
  await guide.release();
  await expect(page.locator(".hsec").first()).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await context.close();
});

test("a phone in class fetches Tug's smaller sheet of animals and plays on it", async ({
  browser,
}) => {
  const asked: string[] = [];
  const room = await classOfTwo(browser, {
    a: async (page) => {
      await page.route(/teams-s\.webp$/, (route) => route.continue());
      await page.addInitScript(() => {
        const drawn = new Set<string>();
        Object.assign(window, { drawn });
        const draw = CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage = function (
          this: CanvasRenderingContext2D,
          ...a
        ) {
          if (a[0] instanceof HTMLImageElement) drawn.add(new URL(a[0].src).pathname);
          return draw.apply(this, a as Parameters<typeof draw>);
        } as typeof draw;
      });
      page.on("request", (r) => {
        if (/teams[^/]*\.webp$/.test(r.url())) asked.push(new URL(r.url()).pathname);
      });
    },
  });
  await choose(room.teacher, "tug");
  await expect.poll(() => asked).toContain("/sea/zoo/teams-s.webp");
  expect(asked).not.toContain("/sea/zoo/teams.webp");
  // The sheet is picked, not merely fetched: it is drawn, both sides stand in the scene and an answer is taken.
  await start(room.teacher);
  await expect(room.a.locator(".tug-s")).toHaveCount(2, { timeout: 10_000 });
  await expect
    .poll(() => room.a.evaluate(() => [...(window as unknown as { drawn: Set<string> }).drawn]))
    .toContain("/sea/zoo/teams-s.webp");
  await respond(room.a);
  await expect(room.a.locator(".fb")).toBeVisible();
  await room.close();
});

test("a child whose wait is stuck reloads and takes their seat back", async ({ browser }) => {
  let other: Awaited<ReturnType<typeof hold>> | undefined;
  const room = await classOfTwo(browser, {
    a: async (page) => {
      other = await hold(page, GULP);
    },
    b: (page) => page.route(GULP, (route) => route.abort()),
  });
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await expect(room.b.getByRole("alert")).toContainText("It did not arrive.");
  await expect(room.b.locator("[data-reload]")).toBeHidden();
  await room.b.locator("[data-retry]").click();
  await room.b.unroute(GULP);
  await room.b.locator("[data-reload]").click();
  await room.b.locator(".resume").click();
  await expect(hint(room.teacher, "1/2")).toBeVisible();
  await other?.release();
  await expect(playing(room.a)).toBeVisible({ timeout: 10_000 });
  await expect(playing(room.b)).toBeVisible();
  await room.close();
});

test("a phone in class fetches its own runner as soon as Zoo Escape is chosen", async ({
  browser,
}) => {
  const asked: string[] = [];
  const room = await classOfTwo(browser, {
    a: (page) => {
      page.on("request", (r) => {
        if (/\/zoo\/(fox|rabbit|panda|elephant|lion)\.webp$/.test(r.url())) asked.push(r.url());
      });
    },
  });
  expect(asked).toEqual([]);
  await choose(room.teacher, "zoo");
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await room.close();
});

// Source: a teacher on a data-saving device reloads in a running round, and the board's drawing was never asked for.
test("a teacher who saves data gets the table's board back after a reload, even past a refusal", async ({
  browser,
}) => {
  const room = await classOfTwo(browser, {}, (page) =>
    page.addInitScript(() =>
      Object.defineProperty(navigator, "connection", { value: { saveData: true } }),
    ),
  );
  await room.teacher.locator("[data-act=changeGame]").click();
  await playGame(room.teacher, "conquest");
  await room.teacher.locator("#source").selectOption("printed");
  await room.teacher.locator("[data-v=same-questions]").click();
  await start(room.teacher);
  const board = room.teacher.locator("[data-slot=table] .conq-scores");
  await expect(board).toBeVisible({ timeout: 10_000 });
  let asked = 0;
  await room.teacher.route(/\/assets\/screen-conquest-[^/]+\.js$/, (route) =>
    asked++ ? route.continue() : route.abort(),
  );
  await room.teacher.reload();
  await room.teacher.locator(".resume").click();
  await expect(board).toBeVisible({ timeout: 20_000 });
  expect(asked).toBe(2);
  await room.close();
});

/** A page whose own script is no longer on the server, as after a new build. */
const replaced = (page: Page) =>
  page.route(/\/assets\/index-[^/]+\.js$/, (route) =>
    route.request().method() === "HEAD" ? route.fulfill({ status: 404 }) : route.continue(),
  );

// The plan keeps the way back into the arena as the first recovery; a refresh is asked for, or comes second.
test("a replaced build keeps the way back to a live seat first, for child and teacher", async ({
  browser,
}) => {
  const room = await classOfTwo(browser, {
    b: async (page) => {
      await page.route(GULP, (route) => route.abort());
      await replaced(page);
    },
  });
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  const recovery = async (page: Page) => {
    await expect(page.getByRole("alert")).toContainText("GetSmartR has been updated.");
    await expect(page.locator(".loading [data-retry]")).toHaveCount(0);
    await expect(page.locator(".loading [data-back]")).toHaveClass(/primary/);
    await expect(page.locator(".loading [data-reload]")).toBeVisible();
  };
  await recovery(room.b);
  await room.b.locator(".loading [data-back]").click();
  await expect(room.b.locator(".resume")).toBeVisible();
  // With that child away the round starts for the other; only a round under way is loaded again after a reload.
  await expect(room.teacher.locator("[data-act=stop]")).toBeVisible();
  await room.teacher.route(GULP, (route) => route.abort());
  await replaced(room.teacher);
  await room.teacher.reload();
  await room.teacher.locator(".resume").click();
  await recovery(room.teacher);
  await room.teacher.locator(".loading [data-back]").click();
  await expect(room.teacher.locator(".resume")).toBeVisible();
  await room.close();
});

// The seat and its score are the host's: a new build takes nothing from a child who finds their way back.
test("a child back after a replaced build finds their seat in the same round, score and all", async ({
  browser,
}) => {
  const room = await classOfTwo(browser);
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await take(room.a, true);
  const score = room.a.getByText("1 eaten");
  await expect(score).toBeVisible();
  await room.a.route(GULP, (route) => route.abort());
  await replaced(room.a);
  await room.a.reload();
  await room.a.locator(".resume").click();
  await expect(room.a.getByRole("alert")).toContainText("GetSmartR has been updated.");
  await room.a.locator(".loading [data-back]").click();
  await expect(room.a.locator(".resume")).toBeVisible();
  // The new build's files are there once the page is loaded afresh.
  await room.a.unroute(GULP);
  await room.a.unroute(/\/assets\/index-[^/]+\.js$/);
  await room.a.reload();
  await room.a.locator(".resume").click();
  await expect(score).toBeVisible({ timeout: 10_000 });
  await room.close();
});

test("with reduced motion, a phone's keyboard takes a slow wait through both languages", async () => {
  const safari = await webkit.launch();
  const context = await safari.newContext({
    viewport: { width: 390, height: 664 },
    reducedMotion: "reduce",
  });
  await context.clock.install();
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const code = await hold(page, SOLO);
  await solo(page).press("Enter");
  await page.clock.runFor(300);
  await expect(page.locator("[data-back]")).toBeFocused();
  await expect(page.getByText("Getting it ready…").first()).toBeVisible();
  expect(await panel(page).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  await page.locator('[data-lang="hu"]').press("Enter");
  await expect(panel(page).getByText("Előkészítés…")).toBeVisible();
  await expect(panel(page).getByText("Getting it ready…")).toBeHidden();
  await page.clock.runFor(5000);
  await expect(page.getByRole("status")).toHaveText("A szokásosnál tovább tart.");
  await page.clock.runFor(10_000);
  await expect(page.getByRole("alert")).toContainText("Nem érkezett meg.");
  await page.locator("[data-retry]").press("Enter");
  await expect(page.locator("[data-back]")).toBeFocused();
  await page.locator('[data-lang="en"]').press("Enter");
  await expect(panel(page).getByText("Getting it ready…")).toBeVisible();
  await code.release();
  await expect(page.locator("[data-act=warmup]")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await context.close();
  await safari.close();
});

test("during the quiet moment the keyboard stays where the child takes it", async ({ browser }) => {
  const { page, context } = await home(browser, { clock: true });
  await hold(page, SOLO);
  await page.clock.pauseAt(Date.now() + 1000);
  await solo(page).press("Enter");
  const elsewhere = page.locator('[data-lang="en"]');
  await elsewhere.focus();
  await page.clock.runFor(300);
  await expect(panel(page)).toBeVisible();
  await expect(elsewhere).toBeFocused();
  await context.close();
});

test("a wait is announced once it shows, in the language in use", async ({ browser }) => {
  const { page, context } = await home(browser, { clock: true });
  await page.locator('[data-lang="hu"]').click();
  await hold(page, SOLO);
  await page.clock.runFor(100);
  await page.clock.pauseAt(Date.now() + 1000);
  await solo(page).click();
  await page.clock.runFor(100);
  await expect(page.locator("#status")).not.toContainText("Előkészítés");
  await page.clock.runFor(300);
  await expect(page.locator("#status")).toHaveText("Előkészítés…");
  await context.close();
});

test("a Join that lands at once shows no panel", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.clock.install();
  const play = await hold(page, /\/assets\/play-[^/]+\.js$/);
  await page.goto("/#/join");
  await page.locator("[data-code]").fill("ABCDEF");
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector(".loading")) document.body.dataset.flashed = "yes";
    }).observe(document.body, { subtree: true, childList: true });
  });
  await page.clock.pauseAt(Date.now() + 1000);
  const knocked = page.waitForEvent("websocket");
  await page.locator("[data-act=knock]").click();
  await expect.poll(() => play.seen.length).toBeGreaterThan(0);
  await page.clock.runFor(80);
  await play.release();
  await knocked;
  await expect(page.locator("body")).not.toHaveAttribute("data-flashed", "yes");
  await context.close();
});

test("a teacher who saves data fetches the class screen only once a start needs it", async ({
  browser,
}) => {
  const asked: string[] = [];
  const room = await classOfTwo(browser, {}, async (page) => {
    // The teacher's page is already open, so this is set on it and not on its next load.
    await page.evaluate(() =>
      Object.defineProperty(navigator, "connection", { value: { saveData: true } }),
    );
    page.on("request", (r) => {
      if (GULP.test(r.url())) asked.push(r.url());
    });
  });
  await choose(room.teacher, "gulp");
  await expect(room.teacher.locator("[data-act=start]")).toBeEnabled();
  expect(asked).toEqual([]);
  await start(room.teacher);
  // The big screen is up over the teacher's page: it was waited for, not left out.
  await expect(room.teacher.locator(".sea-class")).toBeVisible({ timeout: 10_000 });
  expect(new Set(asked).size).toBe(2);
  await room.close();
});

// The plan's art is decoration: every game is playable on the drawing its canvas can make alone.
for (const game of ["tug", "zoo"])
  test(`${game} takes an answer with every painted picture refused`, async ({ browser }) => {
    const room = await classOfTwo(browser, {}, (page) =>
      page.route(/\.webp$/, (route) => route.abort()),
    );
    await choose(room.teacher, game);
    await start(room.teacher);
    if (game === "tug") {
      await expect(room.a.locator(".tug-s")).toHaveCount(2, { timeout: 10_000 });
      await respond(room.a);
      await expect(room.a.locator(".fb")).toBeVisible();
    } else {
      await expect(room.a.locator(".zoo-mini")).toBeVisible({ timeout: 10_000 });
      await play(room.a);
      await expect(room.a.locator(".zoo-mini")).toHaveAttribute(
        "aria-label",
        /You are [1-9]\d* of 56 /,
      );
    }
    await room.close();
  });

test("a lone racer's track is fetched and drawn again when the length changes", async ({
  browser,
}) => {
  const { page, context } = await home(browser);
  await toHome(page);
  const boards: string[] = [];
  page.on("request", (r) => {
    const board = /board-\d+\.webp$/.exec(r.url());
    if (board) boards.push(board[0]);
  });
  await playGame(page, "zoo");
  await expect.poll(() => boards).toContain("board-56.webp");
  const track = page.locator(".zoo-mini");
  await expect(track).toHaveAttribute("data-course", "56");
  await page.locator(".zoo-length select").selectOption("3");
  await expect(track).toHaveAttribute("data-course", "24");
  await expect.poll(() => boards).toContain("board-24.webp");
  await context.close();
});

test("a phone in class fetches the track of the length the teacher has set", async ({
  browser,
}) => {
  const boards: string[] = [];
  const room = await classOfTwo(browser, {
    a: (page) => {
      page.on("request", (r) => {
        const board = /board-\d+\.webp$/.exec(r.url());
        if (board) boards.push(board[0]);
      });
    },
  });
  await choose(room.teacher, "zoo");
  await expect.poll(() => boards).toContain("board-56.webp");
  expect(boards).not.toContain("board-24.webp");
  await room.teacher.getByRole("button", { name: "3 minutes" }).click();
  await expect.poll(() => boards).toContain("board-24.webp");
  await room.close();
});

test("leaving a wait returns the keyboard to where it went during the quiet moment", async ({
  browser,
}) => {
  const { page, context } = await home(browser, { clock: true });
  await hold(page, SOLO);
  const elsewhere = page.locator('[data-lang="en"]');
  await elsewhere.focus();
  await page.clock.pauseAt(Date.now() + 1000);
  // A press that leaves the keyboard in the header, which then moves into the page before the panel shows.
  await solo(page).dispatchEvent("click");
  await page.locator("[data-act=help]").focus();
  await page.clock.runFor(300);
  await expect(page.locator(".loading [data-back]")).toBeFocused();
  await page.locator(".loading [data-back]").press("Enter");
  await expect(page.locator("[data-act=help]")).toBeFocused();
  await context.close();
});

test("leaving a wait returns the keyboard to the control it had moved on to in the page", async ({
  browser,
}) => {
  const { page, context } = await home(browser, { clock: true });
  await hold(page, SOLO);
  await page.clock.pauseAt(Date.now() + 1000);
  await solo(page).press("Enter");
  await page.locator("[data-act=join]").focus();
  await page.clock.runFor(300);
  await page.locator(".loading [data-back]").press("Enter");
  await expect(page.locator("[data-act=join]")).toBeFocused();
  await context.close();
});

// GETS-201: after a few seconds the teacher may start with the ready children. A child let in while the all-ready start
// is still on its way is not ready, and one press then starts without them.
test("one press starts with the ready players, even with a start already on its way", async ({
  browser,
}) => {
  const room = await classOfTwo(browser, {
    b: async (page) => {
      await hold(page, GULP);
    },
  });
  await room.teacher.clock.install();
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await expect(panel(room.b)).toBeVisible();
  await room.teacher.clock.runFor(6000);
  const without = room.teacher.locator("[data-act=without]");
  await expect(without).toBeEnabled();
  // The page's timers stand still from here, so the roster that is about to go holds the start on its way.
  await room.teacher.clock.pauseAt(Date.now() + 60_000);
  await room.b.locator(".loading [data-back]").click();
  await expect(room.teacher.locator(".startbox")).toContainText("1/1 ready");
  const context = await browser.newContext({ viewport: { width: 390, height: 664 } });
  const late = await context.newPage();
  await hold(late, GULP);
  await late.goto(room.a.url());
  await late.locator("[data-act=knock]").click();
  await room.teacher.locator("[data-act=admit]").click();
  // Let in and asked to fetch, so not ready; the teacher's page cannot redraw while its timers stand still.
  await expect(panel(late)).toBeVisible();
  await without.click();
  await room.teacher.clock.resume();
  await expect(playing(room.a)).toBeVisible({ timeout: 10_000 });
  await expect(late.locator("#view")).toContainText("A round is running.");
  await context.close();
  await room.close();
});

// A start still on its way when another tab takes the arena must end there, and leave the old page usable.
test("a teacher's page replaced while a start waits starts nothing and still answers", async ({
  browser,
}) => {
  const room = await classOfTwo(browser, {
    b: async (page) => {
      await hold(page, GULP);
    },
  });
  await room.teacher.clock.install();
  await choose(room.teacher, "gulp");
  await start(room.teacher);
  await expect(panel(room.b)).toBeVisible();
  // The page's timers stand still from here, so the roster that is about to go holds the start on its way.
  await room.teacher.clock.pauseAt(Date.now() + 60_000);
  await room.b.locator(".loading [data-back]").click();
  const opened = room.teacher.waitForEvent("popup");
  await room.teacher.evaluate(() => window.open(location.href));
  const second = await opened;
  await second.locator("[data-act=rehost]").click();
  await expect(second.locator("[data-act=close]")).toBeVisible();
  await room.teacher.clock.resume();
  await expect(room.teacher.getByRole("alert")).toHaveText("This arena is open in another tab.");
  await room.teacher.locator("[data-act=home]").click();
  await expect(room.teacher.locator(".home")).toBeVisible();
  await expect(playing(room.a)).toHaveCount(0);
  await room.close();
});
