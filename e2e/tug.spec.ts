import { expect, type Page, test } from "@playwright/test";
import { hostGame, playGame, toHome } from "./support/picker.ts";
import { open, type Screen, solve } from "./support/screens.ts";

/** One answer as a child gives it, through the screen's own controls: a comparison by its tiles, anything else on the keypad. */
async function respond(page: Page, right = true): Promise<void> {
  await page.waitForSelector(".eq", { timeout: 5000 });
  const line = ((await page.locator(".eq").first().textContent()) ?? "").trim();
  const cmp = /^(\S+) \? (\S+)$/.exec(line);
  if (cmp) {
    const [x, y] = [Number(cmp[1]), Number(cmp[2])];
    const truth = x < y ? 0 : x === y ? 1 : 2;
    const names = ["less than", "equal to", "greater than"];
    await page
      .getByRole("button", { name: names[right ? truth : (truth + 1) % 3] as string, exact: true })
      .click({ timeout: 5000 });
    return;
  }
  // A sum the helper cannot read, or whose answer the keypad cannot type, is sent as 0, which only costs the child that question.
  const solved = solve(line);
  const value = solved !== null && Number.isInteger(solved) && solved >= 0 ? solved : 0;
  for (const ch of String(value + (right ? 0 : 1)))
    await page.locator(`[data-key="${ch}"]`).click({ timeout: 5000 });
  await page.locator("[data-act=submit]").click({ timeout: 5000 });
}

/** The teacher's device opens a room, lets these kids in and chooses Tug of War. */
async function hostTug(host: Screen, kids: Screen[]): Promise<void> {
  await host.page.locator("[data-act=host]").click();
  await host.page.waitForSelector(".bigcode");
  const code = ((await host.page.locator(".bigcode").getAttribute("aria-label")) ?? "")
    .split(": ")[1]
    ?.replace(/ /g, "") as string;
  for (const { page } of kids) {
    await page.locator("[data-act=join]").click();
    await page.locator("[data-code]").fill(code);
    await page.locator("[data-act=knock]").click();
  }
  await expect(host.page.locator(".knocks li")).toHaveCount(kids.length);
  await host.page.locator("[data-act=admitAll]").click();
  for (const { page } of kids) await expect(page.locator(".sticker").first()).toBeVisible();
  await hostGame(host.page, "tug");
}

/** Every key of the number pad is whole on the screen, with nothing over it. */
async function wholeKeys(page: Page): Promise<void> {
  const keys = page.locator(".tug-page .pad button");
  await expect(keys).toHaveCount(13);
  for (const key of await keys.all()) {
    await expect(key).toBeInViewport({ ratio: 1 });
    // A trial click fails on a key that something else covers; Answer is off until a digit is typed.
    if (await key.isEnabled()) await key.click({ trial: true });
  }
}

const knot = async (page: Page) => (await page.locator(".tug figcaption").textContent()) ?? "";

test("a child pulls the rope against the pacer in Tug of War to the end", async ({ browser }) => {
  test.setTimeout(120_000);
  const kid = await open(browser, { width: 390, height: 844 });
  const { page } = kid;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await toHome(page);
  await playGame(page, "tug");
  await expect(page.locator(".tug")).toBeVisible();
  await expect(page.locator(".tug-s")).toHaveCount(2);
  await expect(page.locator(".tug-s").nth(1)).toContainText("Pacer");
  expect(await knot(page)).toContain("level");
  // A wrong answer moves on without pulling; a right one pulls the rope toward the child's side.
  await respond(page, false);
  await expect(page.locator(".fb.bad")).toBeVisible();
  expect(await knot(page)).toContain("level");
  await respond(page);
  await expect(page.locator(".tug figcaption")).toContainText(/ leads by/);
  if (process.env.GAME_SHOTS)
    await page.screenshot({ path: `${process.env.GAME_SHOTS}/tug-solo.png` });
  // The pacer follows the child's own rate, so either side may win; the rope ends the game.
  const won = async () => /all the way/.test(await knot(page));
  for (let i = 0; i < 40 && !(await won()); i++) {
    try {
      await respond(page);
    } catch (e) {
      // The pacer may win while a key is being pressed; then the sum is gone and the game is over.
      if (!(await won())) throw e;
    }
  }
  expect(await knot(page)).toMatch(/pulled the rope all the way over/);
  await expect(page.locator("[data-act=stopTable]")).toHaveText(/results/i);
  await page.locator("[data-act=stopTable]").click();
  await expect(page.locator("h1")).toBeVisible();
  expect(errors).toEqual([]);
  await kid.context.close();
});

test("four kids pull as two teams: every member answers, and the host's board draws the rope", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const host = await open(browser, { width: 1280, height: 800 });
  const kids: Screen[] = [];
  for (let i = 0; i < 4; i++) kids.push(await open(browser, { width: 390, height: 800 }));
  const errors: string[] = [];
  for (const { page } of [host, ...kids]) page.on("pageerror", (e) => errors.push(String(e)));
  await hostTug(host, kids);
  await host.page.locator('[data-act=mode][data-v="same-questions"]').click();
  // Tug of War is only played as teams, so the way to play is not asked.
  await expect(host.page.locator("#play")).toHaveCount(0);
  await expect(host.page.locator("#minutes")).toHaveValue("3");
  await host.page.locator("[data-act=start]").click();

  for (const k of kids) await expect(k.page.locator(".tug")).toBeVisible({ timeout: 60_000 });
  // The round opens the rope over the whole class screen; ✕ gives the teacher the board under it.
  const big = host.page.locator(".sea-class");
  await expect(big.locator(".tug-s")).toHaveCount(2);
  await big.getByRole("button", { name: "Back to the page" }).click();
  await expect(big).toHaveCount(0);
  await expect(host.page.locator(".tug")).toBeVisible();

  const shots = process.env.GAME_SHOTS;
  // Both members of one team answer on their own phones; each right answer pulls at once, no waiting for the other.
  const names = await Promise.all(kids.map((k) => k.page.locator(".teamcard h2").textContent()));
  const mates = kids.filter((_, i) => names[i] === names[0]);
  expect(mates).toHaveLength(2);
  await respond((mates[0] as Screen).page);
  await expect(host.page.locator(".tug-s b").first()).toHaveText(/^[01]$/);
  await expect(host.page.locator(".tug figcaption")).toContainText(/leads by|level/);
  await respond((mates[1] as Screen).page);
  await expect(host.page.locator(".tug figcaption")).toContainText(/leads by/);
  if (shots) {
    await host.page.screenshot({ path: `${shots}/tug-host.png` });
    await (mates[0] as Screen).page.screenshot({ path: `${shots}/tug-kid.png` });
  }
  expect(errors).toEqual([]);
  for (const k of kids) await k.context.close();
  await host.context.close();
});

// Intent, from the request for Tug of War's scene: its page is laid out as the sea games', nothing scrolls on a
// 390 by 780 phone, and every key and label is whole at 320 px in English and Hungarian. On a phone on its side, from a
// finding at 568 by 320, the keys had left the rope no height: the whole picture stands beside them. At 620 by 300, from
// a follow-up to that finding, the bottom row of keys was cut off.
for (const [width, height] of [
  [390, 780],
  [320, 568],
  [568, 320],
  [480, 320],
  [620, 300],
] as const)
  for (const lang of ["en", "hu"] as const)
    test(`Tug of War fills a ${width} by ${height} phone in ${lang} with every key and label whole`, async ({
      browser,
    }) => {
      const { context, page } = await open(browser, { width, height });
      await toHome(page, lang);
      await playGame(page, "tug");
      // A comparison is answered on three tiles; the keypad comes with the next sum.
      await page.waitForSelector(".tug-page .eq");
      for (let i = 0; i < 6 && (await page.locator(".tug-page .tiles").count()); i++)
        await page.locator(".tug-page .tiles button").first().click();
      await wholeKeys(page);
      const whole = ".tug-s, .tug figcaption, .tug-page .sea-hud > *:not([hidden]), .tug-page .eq";
      for (const label of await page.locator(whole).all())
        await expect(label).toBeInViewport({ ratio: 1 });
      const cut = await page
        .locator(whole)
        .evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth + 1).length);
      expect(cut).toBe(0);
      if (width > height) {
        const [rope, answer, finish] = await Promise.all(
          [".tug canvas", ".tug-page .typed", "[data-act=stopTable]"].map((at) =>
            page.locator(at).boundingBox(),
          ),
        );
        if (!rope || !answer || !finish) throw new Error("not on the page");
        expect(rope.x + rope.width).toBeLessThanOrEqual(answer.x);
        expect(finish.y + finish.height).toBeLessThanOrEqual(rope.y);
        expect(rope.y + rope.height).toBe(height);
      }
      expect(
        await page.evaluate(() => [
          document.documentElement.scrollWidth,
          document.documentElement.scrollHeight,
        ]),
      ).toEqual([width, height]);
      const back = lang === "en" ? "Back to the page" : "Vissza az oldalra";
      await page.getByRole("button", { name: back }).click();
      await expect(page.locator(".tug-page.sea-fill")).toHaveCount(0);
      await context.close();
    });

// Intent, from the three follow-ups on hidden keys: every answer control shows without a scroll at 620 by 300, and on
// taller sideways phones such as 667 by 375 and 844 by 390. A class can be asked questions in words, which had pushed
// up to all 13 keys off those screens, and sums of many steps, which had cut off four at 620 by 334. 480 by 317 and
// 620 by 334 are the lowest screens on which a short sum stands over the keys. On a small tablet, such as 1024 by 600, a
// sentence had pushed Answer off the screen, and more keys on smaller ones; 620 by 501 has the least room of them.
test("a question in words or a long sum leaves every Tug of War key on a sideways phone or small tablet", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const sizes = [
    [620, 300],
    [480, 317],
    [620, 334],
    [667, 375],
    [844, 390],
    [620, 501],
    [1024, 600],
  ] as const;
  const host = await open(browser, { width: 1280, height: 800 });
  const kids = [
    await open(browser, { width: 620, height: 300 }),
    await open(browser, { width: 620, height: 300 }),
  ];
  await kids[1]?.page.locator('[data-lang="hu"]').click();
  await hostTug(host, kids);
  await host.page.locator('[data-act=mode][data-v="same-questions"]').click();
  await host.page.locator("[data-fid=skills-sum]").click();
  const ticked = host.page.locator("[data-skill]:checked");
  while ((await ticked.count()) > 0) await ticked.first().click();
  for (const skill of ["measure", "expr.steps"])
    await host.page.locator(`[data-skill="${skill}"]`).check();
  // Only the skills just ticked go up to this level.
  await host.page.getByLabel("Level for everyone").selectOption({ label: "Level 5" });
  await host.page.locator("[data-act=start]").click();
  await Promise.all(
    kids.map(async ({ page }) => {
      const question = page.locator(".tug-page .eq");
      await expect(question).toBeVisible({ timeout: 20_000 });
      // The two kinds of question take turns.
      const asked: string[] = [];
      for (let i = 0; i < 2; i++) {
        asked.push((await question.textContent()) ?? "");
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await expect(question).toBeInViewport({ ratio: 1 });
          await wholeKeys(page);
        }
        await page.locator('[data-key="1"]').click();
        await page.locator("[data-act=submit]").click();
        await expect(question).not.toHaveText(asked[i] as string);
      }
      expect(asked).toContainEqual(expect.stringMatching(/\w+ \w+.*\?$/));
      expect(asked).toContainEqual(expect.stringMatching(/ = \?$/));
    }),
  );
  for (const { context } of [host, ...kids]) await context.close();
});
