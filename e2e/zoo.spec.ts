import { type Browser, expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen } from "./support/screens.ts";
import { answerTo, card, paces, pictures, play } from "./support/zoo.ts";

// Zoo Escape in a Brain Arena: the whole class in one race (the approved plan and the answers to it).

async function arena(browser: Browser, widths: number[], clock = false) {
  const host = await open(browser, { width: 1280, clipboard: true, clock });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids: Screen[] = await Promise.all(
    widths.map((width) => open(browser, { path: link, width, clock })),
  );
  const bad: string[] = [];
  for (const k of [host, ...kids]) k.page.on("pageerror", (e) => bad.push(e.message));
  for (const k of kids) await k.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(widths.length);
  await host.page.locator("[data-act=admitAll]").click();
  const close = async () => {
    for (const k of [host, ...kids]) await k.context.close();
  };
  return { host, kids: kids.map((k) => k.page), bad, close };
}

/** GETS-174: on the narrowest phone the class title reads in whole words, left of the clock and both buttons. */
async function headerFits(host: Page) {
  const was = host.viewportSize();
  await host.setViewportSize({ width: 320, height: 568 });
  const [title, clock, full, shut] = (await host.locator(".zoo-class header").evaluate((header) =>
    ["h1", "time", ".full", ".shut"].map((part) => {
      const el = header.querySelector(part) as HTMLElement;
      const words = document.createRange();
      words.selectNodeContents(el);
      // Text can run out of its own box, so the title and the clock are measured by their words.
      const box = (el.matches("button") ? el : words).getBoundingClientRect();
      const lines = new Set([...words.getClientRects()].map((r) => Math.round(r.top))).size;
      return { left: box.left, right: box.right, width: box.width, lines };
    }),
  )) as [Box, Box, Box, Box];
  expect(title.lines).toBeLessThanOrEqual(2);
  expect(title.right).toBeLessThanOrEqual(clock.left);
  expect(clock.right).toBeLessThanOrEqual(full.left);
  expect(full.right).toBeLessThanOrEqual(shut.left);
  expect(shut.right).toBeLessThanOrEqual(320);
  expect(full.width).toBeGreaterThanOrEqual(44);
  expect(shut.width).toBeGreaterThanOrEqual(44);
  if (was) await host.setViewportSize(was);
}
type Box = { left: number; right: number; width: number; lines: number };

test("six children race as one class, see where the others are and keep their misses to themselves", async ({
  browser,
}) => {
  // Six browsers each run a whole race, three seconds between cards.
  test.setTimeout(150_000);
  const room = await arena(browser, [360, 768, 390, 390, 390, 390]);
  const host = room.host.page;
  const [a, b, c] = room.kids as [Page, Page, Page];
  await c.locator("[data-lang=hu]").click();
  await hostGame(host, "zoo");
  await host.locator("[data-fid=skills-sum]").click();
  // The host's choice of sums survives a look at another game.
  const skill = host.locator('[data-skill="add.within10"]');
  await skill.uncheck();
  await hostGame(host, "sprint");
  await expect(skill).not.toBeChecked();
  await hostGame(host, "zoo");
  await expect(skill).not.toBeChecked();
  await skill.check();
  await host.locator("[data-v=same-questions]").click();
  // The 3-minute race, so six children get home inside the test's time.
  await host.getByRole("button", { name: "3 minutes" }).click();
  await host.locator("[data-act=start]").click();
  const first = await card(a);
  // Six level racers: on the class screen each has a place of its own.
  // Found and measured in one step: a screen redraws whenever a board arrives.
  const places = (page: Page, marks: string) =>
    page.evaluate(
      (css) =>
        new Set(
          [...document.querySelectorAll(css)].map((m) => {
            const r = m.getBoundingClientRect();
            return `${Math.round(r.x)}:${Math.round(r.y)}`;
          }),
        ).size,
      marks,
    );
  await expect.poll(() => places(host, ".zoo-class .trail i")).toBe(6);

  // b's meter has been draining since the card opened, and a rival's answer does not refill it.
  const fill = () =>
    b
      .locator(".zoo-meter span")
      .evaluateAll((all) =>
        all.reduce((n, s) => n + Number((s as HTMLElement).style.getPropertyValue("--fill")), 0),
      );
  const before = await fill();
  await play(a);
  await paces(a, 3);
  // Reported bug: runners stood between sums, in a room too: c, who has answered nothing, sees the board move.
  // Looked at after a's answer, whose speed counts, so that the looking does not slow it.
  expect(await pictures(c)).toBeGreaterThan(4);
  const leader = await host.locator(".zoo-class em:visible").innerText();
  await expect(b.locator(".zoo-say b")).toHaveText(/^Level with /);
  await expect.poll(fill).toBeLessThan(before);
  await play(a);
  await play(a);
  await expect(host.locator("[data-board] li").first()).toContainText("9 paces");
  await expect(host.locator("[data-board] li").first()).toContainText(leader);

  // The looks at seven screens wait until here, where nobody's speed counts: on a busy computer they outlasted the
  // third of the meter that a's first answer needs for its 3 paces.
  expect(await card(b)).toBe(first);
  // Solo practice is a chunk of its own, so racing in a room never downloads it.
  expect(
    await a.evaluate(() =>
      performance.getEntriesByType("resource").some((r) => r.name.includes("/assets/zoo-solo-")),
    ),
  ).toBe(false);
  // One race over every child's whole page, with all six on its corner map.
  for (const p of room.kids) await expect(p.locator(".zoo-fill")).toHaveCount(1);
  await expect(a.locator(".zoo-mini i")).toHaveCount(6);
  await expect(a.locator(".zoo-mini .you")).toHaveCount(1);
  await expect(c.locator(".zoo-mini")).toHaveAccessibleName(/^6 futó az ösvényen/);
  // The class screen takes the host's page too; its cross returns to the live board and the race can be put back.
  const big = host.locator(".zoo-class .trail i");
  await expect(big).toHaveCount(6);
  await headerFits(host);
  await host.getByRole("button", { name: "Back to the page" }).click();
  await expect(host.locator(".zoo-class")).toHaveCount(0);
  await expect(host.locator(".zoo-map.big i")).toHaveCount(6);
  await host.getByRole("button", { name: "Fill the page" }).click();
  await expect(big).toHaveCount(6);

  // b's miss is b's alone: no screen but theirs shows the sum, the buggy or a count of misses.
  await play(b, false);
  await expect(b.locator(".zoo-stage")).toHaveAttribute("data-cart", "1");
  await expect(a.locator(".zoo-stage")).toHaveAttribute("data-cart", "0");
  await expect(host.locator(".host-view")).not.toContainText(/miss|wrong|buggy/i);
  // a's answers never restarted b's card or b's clock: b still runs 3 for a quick answer.
  await play(b);
  await paces(b, 3);

  // A reload keeps the place, the card and the buggy's hold, and the hold still ends with one right answer.
  // Three more: one of them is the earlier miss coming back, which counts no sum twice.
  await play(b, false);
  await play(b, false);
  await play(b, false);
  const waiting = await card(b);
  await expect(b.locator(".zoo-stage")).toHaveAttribute("data-cart", "3");
  await b.reload();
  await b.locator(".resume", { hasText: "Back to arena" }).click();
  expect(await card(b)).toBe(waiting);
  await paces(b, 3);
  await expect(b.locator(".zoo-stage")).toHaveAttribute("data-cart", "3");
  await expect(b.locator(".zoo-say small")).toContainText("The buggy holds you");
  await play(b);
  await expect(b.locator(".zoo-stage")).toHaveAttribute("data-cart", "0");
  await paces(b, 3);

  // Everyone runs home; a, three answers ahead, wins alone.
  await Promise.all(
    room.kids.map(async (p) => {
      // The last button passes an offer up, or takes the longest stones: left alone, it costs seconds of the test.
      const pass = p.locator(".zoo-fork button:visible").last();
      while (!(await p.locator(".result").isVisible())) {
        if (await pass.isVisible()) await pass.click({ timeout: 2000 }).catch(() => {});
        const open = (await p.locator("[data-fact]").isVisible())
          ? (await p.locator("[data-fact]").innerText()).includes("=")
          : false;
        // The last child's answer ends the round, so a card may vanish under the loop.
        if (open) await play(p).catch(() => {});
        else await p.waitForTimeout(200);
      }
    }),
  );
  await expect(a.locator(".result .bigscore b")).toHaveText("24");
  await expect(a.locator(".result .rank")).toHaveText("Your place: 1 of 6");
  await expect(host.locator("[data-board] li")).toHaveCount(6);
  await expect(host.locator("[data-board]")).not.toContainText(/miss|wrong/i);
  // The next round, each child at their own level, starts clean.
  await host.locator("[data-act=again]").click();
  await host.locator("[data-v=own-level]").click();
  await host.locator("[data-act=start]").click();
  await card(a);
  await paces(a, 0);
  await expect(a.locator(".zoo-stage")).toHaveAttribute("data-cart", "0");
  expect(room.bad).toEqual([]);
  await room.close();
});

// Bug: a teacher's reload within the host's save gap lost moves the children had already been shown as counted.
test("a teacher's reload keeps the paces children were just shown", async ({ browser }) => {
  const room = await arena(browser, [390, 390]);
  const host = room.host.page;
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  await host.locator("[data-act=start]").click();
  await Promise.all(
    room.kids.map(async (p) => {
      await play(p);
      await paces(p, 3);
    }),
  );
  await host.reload();
  await host.locator("[data-act=host]").click();
  await expect(host.locator("[data-board] .pts")).toHaveText(["3 paces", "3 paces"]);
  await expect(host.locator(".zoo-class .trail i")).toHaveCount(2);
  for (const p of room.kids) {
    await play(p);
    await expect(host.locator("[data-board] .pts").first()).toHaveText(/paces/);
  }
  await expect(host.locator("[data-board] .pts")).toHaveText([/^[456] paces$/, /^[456] paces$/]);
  expect(room.bad).toEqual([]);
  await room.close();
});

// Approved plan: the host times a card from when it opens, so a slow link shows the meter where the score is.
test("a late card arrives with the meter already where the host will score it", async ({
  browser,
}) => {
  const host = await open(browser, { width: 1280, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  let lag = 0;
  await page.routeWebSocket(/\/arena\//, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((frame) => {
      setTimeout(() => socket.send(frame), lag);
    });
  });
  await page.goto(link);
  await page.locator("[data-act=knock]").click();
  await host.page.locator("[data-act=admitAll]").click();
  await hostGame(host.page, "zoo");
  await host.page.locator("[data-v=same-questions]").click();
  await host.page.locator("[data-act=start]").click();
  await play(page);
  await paces(page, 3);
  await card(page);
  // The answer to the next card reaches the child 3 seconds of pause plus 4.5 of the card's 10 later.
  lag = 7_500;
  await page.locator(".zoo input").fill(String(answerTo(await card(page))));
  await page.locator(".zoo input").press("Enter");
  // The pause is already over when this view lands, so the next card shows at once, its box cleared.
  await expect(page.locator(".zoo input")).toHaveValue("", { timeout: 15_000 });
  await expect(page.locator("[data-fact]")).toContainText("=");
  await expect(page.locator(".zoo-meter .on")).toHaveText("Dash +2");
  lag = 0;
  await play(page);
  await paces(page, 8);
  await context.close();
  await host.context.close();
});

// The approved cracked-crates plan: three right in a row light a crate for every child whatever their place. A pick
// brings a harder sum, which pays 3 extra paces and starts the boost, and it all survives both pages' reloads.
test("the child at the back cracks the same crate as the leader, and reloads keep its boost", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const room = await arena(browser, [390, 390]);
  const host = room.host.page;
  const [a, b] = room.kids as [Page, Page];
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  await host.locator("[data-act=start]").click();
  const offer = (p: Page) => p.locator(".zoo-fork button:visible b");
  for (let n = 0; n < 3; n++) await play(a);
  await expect(offer(a)).toHaveText(["Leaf shield", "Tortoise time", "My usual sum"]);
  for (let n = 0; n < 2; n++) await play(a);
  await paces(a, 15);
  // b's first card has been up since Go, so it runs 1; the next two run 3 each.
  for (let n = 0; n < 3; n++) await play(b);
  await paces(b, 7);
  await expect(offer(b)).toHaveText(["Leaf shield", "Tortoise time", "My usual sum"]);
  await b.getByRole("button", { name: /Leaf shield/ }).click();
  await expect(b.locator(".zoo-say b")).toHaveText("Harder sum!");
  await host.reload();
  await host.locator("[data-act=host]").click();
  await expect(host.locator("[data-board] .pts")).toHaveText(["15 paces", "7 paces"]);
  await b.reload();
  await b.locator(".resume", { hasText: "Back to arena" }).click();
  await expect(b.locator(".zoo-say b")).toHaveText("Harder sum!");
  await play(b);
  // The reloads took some of the card's time, so its speed earns 1, 2 or 3 paces beside the 3 extra.
  await expect(b.locator(".zoo-work")).toHaveText("Leaf shield");
  await expect(b.locator(".zoo-mini")).toHaveAttribute("aria-label", /You are (11|12|13) of/);
  expect(room.bad).toEqual([]);
  await room.close();
});

// The approved knockout plan: half go through, five or fewer race a final, the finish closes when the place is taken,
// the next round starts by itself 20 seconds after the last or sooner on the teacher's press, the rounds survive the
// teacher's reload, a child who was away keeps their place, a late joiner races at once but gets none, and the
// teacher can stop.
test("a knockout halves six children, survives the teacher's reload and ends with one winner", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  // Every screen's clock moves together, so the test can bring the bell forward.
  const room = await arena(browser, [390, 390, 390, 390, 390, 390], true);
  const host = room.host.page;
  const [a, b, c, d] = room.kids as [Page, Page, Page, Page];
  const clocks = [host, ...room.kids];
  const skip = async (time: string) => {
    await Promise.all(clocks.map((p) => p.clock.fastForward(time)));
  };
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  await host.getByRole("button", { name: "Knockout" }).click();
  await host.locator("[data-act=start]").click();
  const screen = host.locator(".zoo-class");
  await expect(screen.locator("h1")).toHaveText("Round 1 of 2");
  await expect(screen.locator("header b")).toHaveText("3 of 3 places left");
  await expect(screen.locator("ol li")).toHaveCount(3);
  await expect(a.locator(".zoo-hud b")).toHaveText("3 places");
  for (const p of [a, b, c]) {
    await play(p);
    await play(p);
  }
  await play(d);
  await expect(a.locator(".zoo-hud b")).toHaveText("In");
  await expect(d.locator(".zoo-hud b")).toHaveText("1 to pass");
  await expect(screen.locator(".trail s")).toBeVisible();

  // a runs on to the first stepping stones, takes two and lands both, leaving any crate on the way alone. Each right
  // answer gains 1 to 3 paces by how fast it is given, so the sums that reach the stones vary with the load on the
  // runner; the test answers until they show.
  const stones = a.getByRole("button", { name: "2 stones +5" });
  let offered = false;
  for (let i = 0; i < 30 && !offered; i++) {
    await play(a);
    offered = await stones.waitFor({ timeout: 3_500 }).then(
      () => true,
      () => false,
    );
  }
  await expect(stones).toBeVisible();
  const along = async () =>
    Number(
      /are (\d+) of/.exec((await a.locator(".zoo-mini").getAttribute("aria-label")) ?? "")?.[1],
    );
  const before = await along();
  await stones.click();
  await play(a);
  await expect(a.locator(".zoo-say b")).toHaveText("Stone 2 of 2");
  await play(a);
  // However quick the sums before, two stones are worth 5 extra paces.
  await expect.poll(along).toBe(before + 5);

  // The newcomer's page is opened before the round ends: the 20 seconds between rounds run on the real clock too.
  const link = b.url();
  const late = await open(browser, { path: link, width: 390, clock: true });
  clocks.push(late.page);
  await skip("05:00");
  await expect(screen.locator(".end h2")).toHaveText("3 go through");
  await expect(screen.locator(".cup-names li")).toHaveCount(3);
  await expect(screen.locator(".end")).toContainText("Next: Final in");
  await expect(screen.locator(".end")).toContainText(
    "Everyone else keeps racing for their own class place.",
  );
  await expect(a.locator(".zoo-say b")).toHaveText("You are through!");
  await expect(d.locator(".zoo-say b")).toHaveText("Out of the cup");

  // b is away when the final starts, and a seventh child knocks between the rounds.
  await b.goto("about:blank");
  await late.page.locator("[data-act=knock]").click();
  await screen.locator(".end [data-act=admitAll]").click({ timeout: 5_000 });

  await skip("00:10");
  await host.reload();
  await host.locator("[data-act=host]").click();
  await expect(screen.locator(".end h2")).toHaveText("3 go through");
  await expect(screen.locator("ol li")).toHaveCount(3);
  // The reload did not count the 20 seconds afresh: half of them are left, and then the final starts by itself.
  await expect(screen.locator("[data-bind=next]")).toHaveText(/^([1-9]|10)$/);
  await skip("00:11");
  await expect(screen.locator("h1")).toHaveText("Final", { timeout: 4_000 });
  await expect(screen.locator("header b")).toHaveText(
    "First finalist home wins. If time runs out, the finalist furthest along wins.",
  );
  await expect(a.locator(".zoo-hud b")).toHaveText("Final");
  await expect(d.locator(".zoo-hud b")).toHaveText("Own place");
  await b.goto(link);
  await b.locator(".resume", { hasText: "Back to arena" }).click();
  await play(b);
  await expect(late.page.locator(".zoo-hud b")).toHaveText("Own place");
  // The late joiner gets furthest and still cannot win.
  await play(late.page);
  await play(late.page);
  // A child who knocks during the final is let in from the class screen and races in it at once.
  const final = await open(browser, { path: link, width: 390, clock: true });
  clocks.push(final.page);
  await final.page.locator("[data-act=knock]").click();
  await screen.getByRole("button", { name: "Let everyone in (1)" }).click();
  await expect(final.page.locator(".zoo-hud b")).toHaveText("Own place");
  await play(final.page);
  // A newcomer must not take the focus from the answer box of a child who is already racing. The roster reaches b
  // before the standings that count the newcomer, so the focus is read only once b has heard of them.
  await expect(b.locator(".zoo-hud strong")).toHaveText(/ of 8(, tied)?$/);
  await expect(b.locator(".zoo input")).toBeFocused();
  await skip("05:00");
  await expect(screen.locator(".end h2")).toHaveText(/ wins the cup$/);
  await expect(screen.locator(".end button")).toHaveCount(0);
  await expect(b.locator(".zoo-say b")).toHaveText("You win the cup!");
  clocks.splice(-2);
  await late.context.close();
  await final.context.close();
  await screen.getByRole("button", { name: "Back to the page" }).click();

  // A second knockout: the teacher starts the final sooner, and another is stopped between rounds.
  const next = async () => {
    await host.getByRole("button", { name: "Next round" }).click();
    await hostGame(host, "zoo");
    await host.locator("[data-v=same-questions]").click();
    await host.getByRole("button", { name: "Knockout" }).click();
    // Start gives places to half of the children the teacher's page counts present, and that page hears of the two
    // closed above only a moment later, so the race waits until six are counted.
    await expect(host.locator(".crowd li:not(.away)")).toHaveCount(6, { timeout: 10_000 });
    await host.locator("[data-act=start]").click();
    await expect(screen.locator("h1")).toHaveText("Round 1 of 2");
    // With nobody moving, a draw would give out the places; a's one sum makes sure a is in the final.
    await play(a);
    await expect.poll(along).toBeGreaterThan(0);
    await skip("05:10");
    await expect(screen.locator(".end h2")).toHaveText("3 go through");
  };
  // A tab whose storage is full or blocked still shows who went through and runs the knockout on.
  await host.evaluate(() => {
    const keep = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.endsWith("cupNext")) throw new DOMException("full", "QuotaExceededError");
      keep.call(this, key, value);
    };
  });
  await next();
  await screen.getByRole("button", { name: "Start now" }).click();
  await expect(screen.locator("h1")).toHaveText("Final");
  // The first one home ends the final with most of its five minutes left.
  const over = screen.locator(".end h2");
  // The child's own distance says when to stop: the teacher's screen hears of it a moment later.
  for (let i = 0; i < 40 && (await along()) < 56; i++) {
    await play(a);
    const stones = a.getByRole("button", { name: "3 stones +9" });
    if (await stones.isVisible()) await stones.click();
  }
  await expect(over).toHaveText(/ wins the cup$/);
  await expect(a.locator(".zoo-say b")).toHaveText("You win the cup!");
  await screen.getByRole("button", { name: "Back to the page" }).click();
  await next();
  await screen.getByRole("button", { name: "Stop the knockout" }).click();
  await expect(screen).toHaveCount(0);
  await expect(host.locator("[data-act=start]")).toBeVisible();
  expect(room.bad).toEqual([]);
  await room.close();
});

// Source: the knockout needs two children at a table, as the start button's hint says. With two in the room it starts;
// once one has left, the start button is disabled.
test("a knockout cannot start once one of two children has left the room", async ({ browser }) => {
  const room = await arena(browser, [390, 390]);
  const host = room.host.page;
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  await host.getByRole("button", { name: "Knockout" }).click();
  await expect(host.locator("[data-act=start]")).toBeEnabled();
  await room.kids[1]?.context().close();
  await expect(host.locator("[data-act=start]")).toBeDisabled({ timeout: 10_000 });
  await expect(host.locator("#why")).toHaveText(
    "This game needs two players at a table. Let in more players to start.",
  );
  expect(room.bad).toEqual([]);
  await room.close();
});

// Source: the teacher may pick only adding, subtracting, multiplying and dividing for Zoo Escape. The catalog has 13
// such skills (add 5, sub 5, mul 2, div 1) among its 18 entries, so the list shows 13 and never a missing number.
test("the teacher's Zoo Escape sums are only the four operations", async ({ browser }) => {
  const host = await open(browser, { width: 1280 });
  await host.page.locator("[data-act=host]").click();
  await hostGame(host.page, "zoo");
  await host.page.locator("[data-fid=skills-sum]").click();
  await expect(host.page.locator("input[data-skill]")).toHaveCount(13);
  await expect(host.page.locator('[data-skill="add.within10"]')).toBeVisible();
  await expect(host.page.locator('[data-skill="missing.number"]')).toHaveCount(0);
  await expect(host.page.locator('[data-skill="fraction.of"]')).toHaveCount(0);
  await host.context.close();
});

// Source: the 5-minute race is the default, and the approved cracked-crates plan makes it 56 paces; the 3-minute
// one runs 24.
test("a class race that is not changed runs 5 minutes and 56 paces", async ({ browser }) => {
  const room = await arena(browser, [390], true);
  const host = room.host.page;
  const [a] = room.kids as [Page];
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  await host.locator("[data-act=start]").click();
  await card(a);
  await expect(a.locator(".zoo-mini")).toHaveAttribute("aria-label", /You are 0 of 56 /);
  expect(room.bad).toEqual([]);
  await room.close();
});

// Source: Escape closes the race's full page on a child's screen and the class screen, and the teacher's page behind the
// class screen is out of reach only while the screen covers it.
test("Escape closes the full race and the class screen, and the page behind is inert only while covered", async ({
  browser,
}) => {
  const room = await arena(browser, [390], true);
  const host = room.host.page;
  const [a] = room.kids as [Page];
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  const inertBefore = await host.evaluate(() => document.querySelectorAll("[inert]").length);
  await host.locator("[data-act=start]").click();
  await card(a);
  await expect(a.locator(".zoo-fill")).toHaveCount(1);
  await expect(host.locator(".zoo-class")).toBeVisible();
  await expect
    .poll(() => host.evaluate(() => document.querySelectorAll("[inert]").length))
    .toBeGreaterThan(inertBefore);
  await host.keyboard.press("Escape");
  await expect(host.locator(".zoo-class")).toHaveCount(0);
  await expect
    .poll(() => host.evaluate(() => document.querySelectorAll("[inert]").length))
    .toBe(inertBefore);
  await a.keyboard.press("Escape");
  await expect(a.locator(".zoo-fill")).toHaveCount(0);
  await a.getByRole("button", { name: "Fill the page" }).click();
  await expect(a.locator(".zoo-fill")).toHaveCount(1);
  expect(room.bad).toEqual([]);
  await room.close();
});

// Source: an ordinary class race counts the children home on the class screen and lists them in the order they arrive;
// a child who is home gets no new sum, while the classmates still race.
test("the class screen counts and lists children home, and a child home gets no new sum", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const room = await arena(browser, [390, 390], true);
  const host = room.host.page;
  const [a, b] = room.kids as [Page, Page];
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  // The 3-minute race, 24 paces to the waterfall, so the first child gets home inside the test's time.
  await host.getByRole("button", { name: "3 minutes" }).click();
  await host.locator("[data-act=start]").click();
  await card(a);
  await card(b);
  await expect(host.locator(".zoo-class header b")).toHaveText("0 of 2 home");
  const pace = async () =>
    Number(
      (await a.locator(".zoo-mini").getAttribute("aria-label"))?.match(/You are (\d+) of/)?.[1],
    );
  while ((await pace()) < 24) await play(a);
  await expect(host.locator(".zoo-class header b")).toHaveText("1 of 2 home", { timeout: 15_000 });
  await expect(host.locator(".zoo-class ol li").first()).toHaveText(/^1\. .+/);
  await expect(host.locator(".zoo-class ol li").nth(1)).toHaveText("2.");
  // The child at the waterfall has no answer box and no new sum, while the classmate's race goes on.
  await expect(a.locator(".zoo input")).toBeHidden();
  await expect(a.locator("[data-fact]")).not.toContainText("=");
  await expect(b.locator("[data-fact]")).toContainText("=", { timeout: 12_000 });
  expect(room.bad).toEqual([]);
  await room.close();
});

// Source: when the teacher's page drops out during a race, the child is told the host is away, cannot answer, and
// carries on once the teacher is back.
test("a child is told the teacher is away during a race, cannot answer, and carries on when they return", async ({
  browser,
}) => {
  const room = await arena(browser, [390]);
  const host = room.host.page;
  const [a] = room.kids as [Page];
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  await host.getByRole("button", { name: "3 minutes" }).click();
  await host.locator("[data-act=start]").click();
  await card(a);
  await host.reload();
  await expect(a.locator(".zoo-say small")).toHaveText(
    "The host's connection dropped. Waiting for them to come back…",
  );
  await expect(a.locator(".zoo input")).toHaveJSProperty("readOnly", true);
  await host.locator("[data-act=host]").click();
  await play(a);
  await expect(a.locator(".zoo-say small")).not.toHaveText(/connection dropped/);
  expect(room.bad).toEqual([]);
  await room.close();
});

// Bug: three Hungarian lines had one fixed ending for every number, so a class of seven read "a 7-ból" and "4-an".
test("a Hungarian class of seven reads its race and its knockout without a wrong number ending", async ({
  browser,
}) => {
  const room = await arena(browser, [390, 390, 390, 390, 390, 390, 390], true);
  const host = room.host.page;
  const pages = [host, ...room.kids];
  for (const p of pages) await p.locator("[data-lang=hu]").click();
  const skip = (time: string) => Promise.all(pages.map((p) => p.clock.fastForward(time)));
  const screen = host.locator(".zoo-class");
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  await host.getByRole("button", { name: "3 perc" }).click();
  await host.locator("[data-act=start]").click();
  await expect(screen.locator("header b")).toHaveText("Célban: 0 / 7");
  // The longest title of the two languages: "Szökés az állatkertből".
  await headerFits(host);
  await skip("03:10");
  await host.locator("[data-act=again]").click();
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  await host.getByRole("button", { name: "Kieséses" }).click();
  await host.locator("[data-act=start]").click();
  await expect(screen.locator("header b")).toHaveText("Szabad hely: 4 / 4");
  await expect(screen.locator("h1")).toHaveText("1. kör / 2");
  await skip("05:10");
  await expect(screen.locator(".end h2")).toHaveText("4 versenyző jutott tovább");
  // GETS-174: a zero-pace tie is drawn, and the four qualifiers hear their own result.
  await expect(screen.locator(".cup-names li")).toHaveCount(4);
  await expect(screen.locator(".end")).toContainText("sorsolás döntött");
  await expect(screen.locator(".end")).toContainText(
    "A többiek a saját osztálybeli helyezésükért futnak tovább.",
  );
  // The names took the podium's boxes, so a phone showed 3 of 20 at a time: each is now as wide as its words, its 8 px
  // of room on both sides and its border.
  const spare = await screen.locator(".cup-names li").evaluateAll((all) =>
    all.map((li) => {
      const words = document.createRange();
      words.selectNodeContents(li);
      return li.getBoundingClientRect().width - words.getBoundingClientRect().width;
    }),
  );
  expect(Math.max(...spare)).toBeLessThanOrEqual(19);
  const told = async () =>
    (await Promise.all(room.kids.map((p) => p.locator(".zoo-say b").innerText()))).filter(
      (said) => said === "Továbbjutottál!",
    ).length;
  await expect.poll(told).toBe(4);
  const names = await screen.locator(".cup-names li").allTextContents();
  const child = room.kids[0] as Page;
  const wasThrough = (await child.locator(".zoo-say b").innerText()) === "Továbbjutottál!";
  await screen.getByRole("button", { name: "Vissza az oldalra" }).click();
  await host.locator("[data-lang=en]").click();
  await expect(host.locator(".cup-names li")).toHaveText(names);
  await child.locator("[data-lang=en]").click();
  await expect(child.locator(".zoo-say b")).toHaveText(
    wasThrough ? "You are through!" : "Out of the cup",
  );
  expect(room.bad).toEqual([]);
  await room.close();
});
