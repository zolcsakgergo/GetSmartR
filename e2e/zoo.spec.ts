import { type Browser, expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen } from "./support/screens.ts";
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

  await play(a);
  await paces(a, 3);
  // A rival sees the distance, and the leader is named on the class screen.
  const leader = await host.locator(".zoo-map.big em").innerText();
  await expect(b.locator(".zoo-say b")).toHaveText(/^Level with /);
  await play(a);
  await play(a);
  await expect(b.locator(".zoo-stage q.ahead:visible, .zoo-stage i:visible")).not.toHaveCount(0);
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

  // A reload keeps the place, the missed sum and the card.
  const waiting = await card(b);
  await b.reload();
  await b.locator("[data-act=knock]").click();
  expect(await card(b)).toBe(waiting);
  await paces(b, 3);
  await expect(b.locator(".zoo-stage > s")).toHaveAttribute("data-at", "1");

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
