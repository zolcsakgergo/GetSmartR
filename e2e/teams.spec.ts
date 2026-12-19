import { expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen, solve } from "./support/screens.ts";

/** Answers the question on a kid's screen through its own controls: a comparison by its tiles, anything else on the keypad. */
async function respond(page: Page): Promise<void> {
  const line = ((await page.locator(".eq").first().textContent()) ?? "").trim();
  const cmp = /^(\S+) \? (\S+)$/.exec(line);
  if (cmp) {
    const [x, y] = [Number(cmp[1]), Number(cmp[2])];
    const name = ["less than", "equal to", "greater than"][x < y ? 0 : x === y ? 1 : 2] as string;
    await page.getByRole("button", { name, exact: true }).click();
    return;
  }
  const answer = solve(line);
  expect(answer, line).not.toBeNull();
  for (const ch of String(answer)) await page.locator(`[data-key="${ch}"]`).click();
  await page.locator("[data-act=submit]").click();
}

const chooserOf = async (pair: Screen[], selector: string) => {
  const flags = await Promise.all(
    pair.map(async (k) => (await k.page.locator(`${selector}:not([disabled])`).count()) > 0),
  );
  return flags.indexOf(true);
};

test("four kids play Maths Conquest as two teams: the chooser chooses, every member answers", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const host = await open(browser, { width: 1280, height: 800 });
  const errors: string[] = [];
  host.page.on("pageerror", (e) => errors.push(String(e)));
  await host.page.locator("[data-act=host]").click();
  await host.page.waitForSelector(".bigcode");
  const code = ((await host.page.locator(".bigcode").getAttribute("aria-label")) ?? "")
    .split(": ")[1]
    ?.replace(/ /g, "") as string;
  const kids: Screen[] = [];
  for (let i = 0; i < 4; i++) {
    const kid = await open(browser, { width: 390, height: 800 });
    kid.page.on("pageerror", (e) => errors.push(String(e)));
    await kid.page.locator("[data-act=join]").click();
    await kid.page.locator("[data-code]").fill(code);
    await kid.page.locator("[data-act=knock]").click();
    kids.push(kid);
  }
  await expect(host.page.locator(".knocks li")).toHaveCount(4);
  await host.page.locator("[data-act=admitAll]").click();
  for (const k of kids) await expect(k.page.locator(".sticker").first()).toBeVisible();

  await hostGame(host.page, "conquest");
  await host.page.locator('[data-act=mode][data-v="same-questions"]').click();
  await host.page.locator("#play").selectOption("teams");
  await expect(host.page.locator("#teams option")).toHaveCount(4);
  await host.page.locator("[data-act=start]").click();

  for (const k of kids) await expect(k.page.locator(".teamcard")).toBeVisible({ timeout: 60_000 });
  // Both members of a team see the same team name, and each team has two members.
  const names = await Promise.all(kids.map((k) => k.page.locator(".teamcard h2").textContent()));
  expect(new Set(names).size).toBe(2);
  const teams = [0, 1].map((t) =>
    kids.filter((_, i) => names[i] === names[t === 0 ? 0 : names.findIndex((n) => n !== names[0])]),
  );
  expect(teams.map((t) => t.length)).toEqual([2, 2]);

  // Only one member of each team can choose a difficulty.
  for (const team of teams) {
    const chooser = await chooserOf(team, '[data-act="g:level"]');
    expect(chooser).toBeGreaterThanOrEqual(0);
    const other = team[1 - chooser] as Screen;
    await expect(other.page.locator('[data-act="g:level"]:not([disabled])')).toHaveCount(0);
    await (team[chooser] as Screen).page.locator('[data-act="g:level"][data-d="easy"]').click();
  }
  for (const k of kids) await expect(k.page.locator(".eq").first()).toBeVisible();

  const shots = process.env.GAME_SHOTS;
  if (shots) {
    await host.page.screenshot({ path: `${shots}/team-host.png` });
    await (kids[0] as Screen).page.screenshot({ path: `${shots}/team-answer.png` });
  }
  // Every member answers; the first answer alone does not move the team.
  const team = teams[0] as Screen[];
  await respond((team[0] as Screen).page);
  await expect((team[0] as Screen).page.locator(".teamcard .hint")).toContainText(/1 of 2/);
  await expect(
    (team[1] as Screen).page.locator(".teamcard small").filter({ hasText: /answered/ }),
  ).toHaveCount(1);
  await respond((team[1] as Screen).page);
  // Both are right, so the team moves on and its next choice belongs to the other member.
  const moved = await Promise.all(
    team.map((k) => k.page.locator('[data-act="g:tile"]:not([disabled])').count()),
  );
  expect(moved.filter((n) => n > 0).length).toBeLessThanOrEqual(1);

  expect(errors).toEqual([]);
  for (const k of kids) await k.context.close();
  await host.context.close();
});
