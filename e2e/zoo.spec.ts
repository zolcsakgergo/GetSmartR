import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen, solve } from "./support/screens.ts";
import { card, paces, play } from "./support/zoo.ts";

// Zoo Escape in a Brain Arena: the whole class in one race (the approved plan and the answers to it).

async function arena(browser: Browser, widths: number[]) {
  const host = await open(browser, { width: 1280, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids: Screen[] = await Promise.all(
    widths.map((width) => open(browser, { path: link, width })),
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
  await host.locator("[data-act=start]").click();
  const first = await card(a);
  expect(await card(b)).toBe(first);
  // Solo practice is a chunk of its own, so racing in a room never downloads it.
  expect(
    await a.evaluate(() =>
      performance.getEntriesByType("resource").some((r) => r.name.includes("/assets/zoo-solo-")),
    ),
  ).toBe(false);
  // One race: everyone is on a child's trail map, the four nearest as faces and the sixth as a dot.
  await expect(a.locator(".zoo-map i")).toHaveCount(6);
  await expect(a.locator(".zoo-map i.dot")).toHaveCount(1);
  await expect(a.locator(".zoo-stage i:visible")).toHaveCount(5);
  await expect(a.locator(".zoo-stage i.me em")).toHaveText("You");
  await expect(c.locator(".zoo-stage i.me em")).toHaveText("Te");
  await expect(host.locator(".zoo-map.big i")).toHaveCount(6);

  // Six level racers: on the class screen and as faces on a child's map, each has a place of its own.
  const places = (marks: Locator) =>
    marks.evaluateAll(
      (all) =>
        new Set(
          all.map((m) => {
            const r = m.getBoundingClientRect();
            return `${Math.round(r.x)}:${Math.round(r.y)}`;
          }),
        ).size,
    );
  expect(await places(host.locator(".zoo-map.big i"))).toBe(6);
  expect(await places(a.locator(".zoo-map i:not(.dot)"))).toBe(5);

  const animal = (await a.locator(".zoo-map i.me").getAttribute("class"))?.split(" ")[0] ?? "";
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
  // A rival sees who is ahead and by how much, drawn ahead of them on the stage.
  const leader = await host.locator(".zoo-map.big em").innerText();
  await expect(b.locator(".zoo-say b")).toHaveText(/^Level with /);
  const rival = b.locator(".zoo-stage i:not(.me)", { hasText: leader });
  await expect(rival).toBeVisible();
  const left = (el: Locator) =>
    el.evaluate((e) => Number.parseFloat((e as HTMLElement).style.left));
  expect(await left(rival)).toBeGreaterThan(await left(b.locator(".zoo-stage i.me")));
  expect(await fill()).toBeLessThan(before);
  await play(a);
  await play(a);
  // Too far to draw: the same rival is now a pin on the ahead side with the true distance.
  await expect(rival).toBeHidden();
  await expect(b.locator(`.zoo-stage q.ahead.${animal} em`)).toHaveText("+9");
  await expect(host.locator("[data-board] li").first()).toContainText("9 paces");
  await expect(host.locator("[data-board] li").first()).toContainText(leader);

  // b's miss is b's alone: no screen but theirs shows the sum, the buggy or a count of misses.
  await play(b, false);
  await expect(b.locator(".zoo-stage > s")).toHaveAttribute("data-at", "1");
  await expect(a.locator(".zoo-stage > s")).toHaveAttribute("data-at", "0");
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
  await expect(b.locator(".zoo-stage > s")).toHaveAttribute("data-at", "3");
  await b.reload();
  await b.locator("[data-act=knock]").click();
  expect(await card(b)).toBe(waiting);
  await paces(b, 3);
  await expect(b.locator(".zoo-stage > s")).toHaveAttribute("data-at", "3");
  await expect(b.locator(".zoo-say small")).toContainText("The buggy holds you");
  await play(b);
  await expect(b.locator(".zoo-stage > s")).toHaveAttribute("data-at", "0");
  await paces(b, 3);

  // Everyone runs home; a, three answers ahead, wins alone.
  await Promise.all(
    room.kids.map(async (p) => {
      while (!(await p.locator(".result").isVisible())) {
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
  await expect(a.locator(".zoo-stage > s")).toHaveAttribute("data-at", "0");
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
  await expect(host.locator(".zoo-map.big i")).toHaveCount(2);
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
  await page.locator(".zoo input").fill(String(solve(`${await card(page)} = ?`)));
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

// docs/deploying.md: a room that spans a deploy carries on.
test("a race saved before the update carries on when the teacher's page reloads", async ({
  browser,
}) => {
  const room = await arena(browser, [390]);
  const host = room.host.page;
  const [a] = room.kids as [Page];
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  await host.locator("[data-act=start]").click();
  await play(a);
  await paces(a, 3);
  // The earlier game saved no version with its round.
  await host.addInitScript(() => {
    const saved = JSON.parse(sessionStorage.getItem("gsr:v1:hostSnapshot") ?? "null");
    if (saved?.snapshot.state.round?.hosted) {
      delete saved.snapshot.state.round.hosted.version;
      sessionStorage.setItem("gsr:v1:hostSnapshot", JSON.stringify(saved));
    }
  });
  await host.reload();
  await host.locator("[data-act=host]").click();
  // Its ten-pace rules replay the one right answer, and the child's page plays on against them.
  await expect(host.locator("[data-board] .pts")).toHaveText(["1 paces"]);
  await expect(a.locator(".zoo-map")).toHaveAttribute("aria-label", /You are 1 of 10/);
  await play(a);
  await expect(a.locator(".zoo-map")).toHaveAttribute("aria-label", /You are 2 of 10/);
  await expect(host.locator("[data-board] .pts")).toHaveText(["2 paces"]);
  // Every old-rules answer earns one pace, and the meter says so.
  await card(a);
  await expect(a.locator(".zoo-meter .on")).toHaveText("Trot +1");
  // Caught at the third miss: the results keep the right answers and the place on the ten-pace trail.
  for (let i = 0; i < 3; i++) await play(a, false);
  await expect(a.locator(".result .facts dd").first()).toHaveText("2");
  await expect(a.locator(".zoo-map")).toHaveAttribute("aria-label", /You are 2 of 10/);
  await expect(a.locator(".zoo-stage b")).not.toHaveText("Escaped!");
  expect(room.bad).toEqual([]);
  await room.close();
});

// The approved plan: the last two, three or more behind the leader, find a vine swing in their crate: up to 5 paces,
// never past the next racer. The host judges it and it survives a reload.
test("the child at the back swings towards the leader with a crate that a reload keeps", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const room = await arena(browser, [390, 390]);
  const host = room.host.page;
  const [a, b] = room.kids as [Page, Page];
  await hostGame(host, "zoo");
  await host.locator("[data-v=same-questions]").click();
  await host.locator("[data-act=start]").click();
  for (let n = 0; n < 5; n++) await play(a);
  await paces(a, 15);
  // b's first card has been up since Go, so it runs 1; the next two run 3 each.
  for (let n = 0; n < 3; n++) await play(b);
  const item = b.locator(".zoo-item");
  await expect(item).toHaveAccessibleName("Use Vine swing");
  await b.reload();
  await b.locator("[data-act=knock]").click();
  await expect(item).toHaveAccessibleName("Use Vine swing");
  await paces(b, 7);
  await item.click();
  await paces(b, 12);
  await expect(b.locator(".zoo-stage b")).toHaveText("Vine swing +5");
  await expect(item).toHaveText("Crate in 3");
  await expect(host.locator("[data-board] .pts")).toHaveText(["15 paces", "12 paces"]);
  expect(room.bad).toEqual([]);
  await room.close();
});
