// The asks these journeys serve, from a walk through the whole app as a teacher and a late child: an approval the
// teacher presses counts; a child who knocks during a round is seen and told why they wait; a knock never takes the
// teacher's press or moves the page; closing the arena and stopping a round ask first; a chosen setting shows; and a
// team round says who won.
import { type Browser, expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen, solve } from "./support/screens.ts";

async function arena(browser: Browser, lang: "en" | "hu" = "en") {
  const host = await open(browser, { width: 1280, height: 720 });
  if (lang === "hu") await host.page.locator('[data-lang="hu"]').click();
  await host.page.locator("[data-act=host]").click();
  const label = await host.page.locator(".bigcode").getAttribute("aria-label");
  const code = (label?.split(": ")[1] ?? "").replace(/ /g, "");
  return { host, code };
}

async function knock(browser: Browser, code: string): Promise<Screen> {
  const kid = await open(browser);
  await kid.page.locator("[data-act=join]").click();
  await kid.page.locator("[data-code]").fill(code);
  await kid.page.locator("[data-act=knock]").click();
  return kid;
}

async function admitted(browser: Browser, host: Page, code: string): Promise<Screen> {
  const kid = await knock(browser, code);
  await host.locator("[data-act=admit]").click();
  // Announced sentences are repeated in the status line 30 ms later, so only the page itself is searched.
  await expect(kid.page.locator("#view").getByText("You are in!")).toBeVisible();
  return kid;
}

async function sameForAll(host: Page, game: string) {
  await hostGame(host, game);
  await host.locator('[data-act=mode][data-v="same-questions"]').click();
}

const RUNNING = "A round is running. You can play the next one.";

test("the teacher's approval opens a detective's next mission", async ({ browser }) => {
  const { host, code } = await arena(browser);
  const kid = await admitted(browser, host.page, code);
  await sameForAll(host.page, "detectives");
  await host.page.locator('[data-flag="hostCheck"]').check();
  await host.page.locator("[data-act=start]").click();

  await expect(kid.page.locator(".sumline .sum").first()).toBeVisible({ timeout: 15_000 });
  for (const sum of await kid.page.locator(".sumline .sum").allTextContents()) {
    // A mission's sum may chain operations, which the keypad games' one-step reader does not take.
    const digit = Function(
      `return ${sum.replace(/[=?]/g, "").replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-")}`,
    )() as number;
    await kid.page.locator(`[data-key="${digit}"]`).click();
  }
  await kid.page.locator("[data-act=submit]").click();
  await host.page.locator("[data-act=approve]").click();
  await expect(kid.page.getByText("Mission 2 of 10")).toBeVisible();
  await kid.context.close();
  await host.context.close();
});

test("a late knock shows during a round, the child is told, and stopping the round asks first", async ({
  browser,
}) => {
  const { host, code } = await arena(browser);
  const kid = await admitted(browser, host.page, code);
  await sameForAll(host.page, "sprint");
  await host.page.locator("[data-act=start]").click();
  await expect(kid.page.locator(".eq")).toBeVisible({ timeout: 15_000 });

  const late = await knock(browser, code);
  await expect(host.page.locator(".knocks li")).toHaveCount(1);
  await expect(late.page.getByText(RUNNING)).toBeVisible();
  await host.page.locator("[data-act=admit]").click();
  await expect(late.page.locator("#view").getByText("You are in!")).toBeVisible();
  await expect(late.page.getByText(RUNNING)).toBeVisible();

  await host.page.getByRole("button", { name: "Stop the round" }).click();
  await host.page.getByRole("button", { name: "Keep playing" }).click();
  await expect(host.page.locator("dialog")).toHaveCount(0);
  await expect(kid.page.locator(".eq")).toBeVisible();

  await host.page.getByRole("button", { name: "Stop the round" }).click();
  await host.page.locator("dialog button[value=yes]").click();
  await expect(host.page.locator("[data-act=again]")).toBeVisible();
  await expect(kid.page.locator(".result")).toBeVisible();
  // With the round over, the child who came in late waits for the next one like anyone else.
  await expect(late.page.getByText(RUNNING)).toHaveCount(0);
  for (const s of [late, kid, host]) await s.context.close();
});

test("a knock during the teacher's press neither takes the press nor moves the page", async ({
  browser,
}) => {
  const { host, code } = await arena(browser);
  const first = await knock(browser, code);
  const letIn = host.page.locator("[data-act=admit]");
  const at = await letIn.boundingBox();
  if (!at) throw new Error("No one to let in");
  await host.page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await host.page.mouse.down();
  const second = await knock(browser, code);
  // The host saves a knock as it takes it in. Neither screen shows that it has: the child's reads the same before,
  // and the teacher's waits for the release.
  const name = (await second.page.locator(".wait .name").textContent()) ?? "";
  await host.page.waitForFunction(
    (n) => [...Object.values(sessionStorage), ...Object.values(localStorage)].join().includes(n),
    name,
  );
  await host.page.mouse.up();
  await expect(first.page.locator("#view").getByText("You are in!")).toBeVisible();
  await expect(host.page.locator(".knocks li")).toHaveCount(1);

  await hostGame(host.page, "gulp");
  const fast = host.page.locator('[data-fid="swim-fast"]');
  await fast.click();
  await host.page.evaluate(() => scrollTo(0, 0));
  const before = (await fast.boundingBox())?.y;
  const third = await knock(browser, code);
  await expect(host.page.locator(".knocks li")).toHaveCount(2);
  // Under half a pixel: the page scrolls in whole device pixels.
  expect((await fast.boundingBox())?.y).toBeCloseTo(before ?? 0, 0);
  for (const s of [first, second, third, host]) await s.context.close();
});

test("Big Gulp shows the speed the teacher chose", async ({ browser }) => {
  const { host } = await arena(browser);
  await hostGame(host.page, "gulp");
  await host.page.getByRole("button", { name: "Fast", exact: true }).click();
  await expect(host.page.locator('[data-fid="swim-fast"]')).toHaveAttribute("aria-pressed", "true");
  await expect(host.page.locator('[data-fid="swim-medium"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await host.context.close();
});

test("in Hungarian, locking reads unlike closing, and closing asks first", async ({ browser }) => {
  const { host, code } = await arena(browser, "hu");
  const kid = await knock(browser, code);
  await expect(host.page.getByRole("button", { name: "Kopogtatás letiltása" })).toBeVisible();
  const close = host.page.getByRole("button", { name: "Aréna bezárása" });

  await close.click();
  // Enter takes the safe answer, so a second press by habit keeps the class in.
  await host.page.keyboard.press("Enter");
  await expect(host.page.locator("dialog")).toHaveCount(0);
  await expect(host.page.locator(".bigcode")).toBeVisible();

  await close.click();
  await host.page.locator("dialog button[value=yes]").click();
  await expect(kid.page.getByText("The host closed the arena.")).toBeVisible();
  await kid.context.close();
  await host.context.close();
});

test("a stopped Tug of War names the team that pulled ahead", async ({ browser }) => {
  const { host, code } = await arena(browser);
  const kids = [
    await admitted(browser, host.page, code),
    await admitted(browser, host.page, code),
  ] as const;
  await sameForAll(host.page, "tug");
  await host.page.locator("[data-act=start]").click();

  const puller = kids[0].page;
  await expect(puller.locator(".eq").first()).toBeVisible({ timeout: 15_000 });
  const team = await puller.locator(".teamcard h2").textContent();
  const line = ((await puller.locator(".eq").first().textContent()) ?? "").trim();
  const compare = /^(\S+) \? (\S+)$/.exec(line);
  if (compare) {
    const [x, y] = [Number(compare[1]), Number(compare[2])];
    const name = ["less than", "equal to", "greater than"][x < y ? 0 : x === y ? 1 : 2] as string;
    await puller.getByRole("button", { name, exact: true }).click();
  } else {
    for (const ch of String(solve(line))) await puller.locator(`[data-key="${ch}"]`).click();
    await puller.locator("[data-act=submit]").click();
  }
  await expect(puller.locator(".eq").first()).not.toHaveText(line);

  // The rope opens over the class screen; the round's controls are behind it.
  await host.page.getByRole("button", { name: "Back to the page" }).click();
  await host.page.getByRole("button", { name: "Stop the round" }).click();
  await host.page.locator("dialog button[value=yes]").click();
  for (const page of [host.page, puller, kids[1].page])
    await expect(page.getByRole("heading", { name: `Winner: ${team}` })).toBeVisible();
  for (const s of [...kids, host]) await s.context.close();
});
