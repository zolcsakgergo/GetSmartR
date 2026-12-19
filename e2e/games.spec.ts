import { expect, type Page, test } from "@playwright/test";
import { strings } from "../apps/web/src/app/games/strings.ts";
import { answer, open, solve } from "./support/screens.ts";

const SHOTS = process.env.GAME_SHOTS;

async function toMenu(page: Page, lang: "en" | "hu"): Promise<void> {
  if (lang === "hu") await page.locator('[data-lang="hu"]').click();
  await page.locator("[data-act=practise]").click();
  await page.locator("[data-act=warmup]").click();
  for (let i = 0; i < 8; i++) {
    await page.waitForSelector(".eq");
    await answer(page, true, lang);
  }
}

/** Types a number on the keypad and sends it; Hungarian writes the decimal comma. */
async function typeNumber(page: Page, value: number, lang: "en" | "hu"): Promise<void> {
  const keys = await page
    .locator("[data-key]")
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key as string));
  let text = String(value).replace(".", lang === "hu" ? "," : ".");
  // The helper's reading of a question can be off (a sign this keypad does not offer); a miss is tolerated.
  if ([...text].some((ch) => !keys.includes(ch))) text = "0";
  for (const ch of text) {
    await page.locator(`[data-key="${ch}"]`).click();
  }
  await page.locator("[data-act=submit]").click();
}

const question = async (page: Page) =>
  ((await page.locator(".eq").first().textContent()) ?? "").trim();

/** Answers the question on screen through its own controls; a kind the helper cannot work out gets a miss, which every flow tolerates. */
async function answerAny(page: Page, lang: "en" | "hu"): Promise<void> {
  await page.waitForSelector(".eq");
  const line = await question(page);
  if ((await page.locator("[data-act=pick]").count()) > 0) {
    await page.locator("[data-act=pick]").first().click();
    return;
  }
  const cmp = /^(\S+) \? (\S+)$/.exec(line);
  if (cmp && (await page.locator(".tiles").count()) > 0) {
    const [x, y] = [Number(cmp[1]), Number(cmp[2])];
    const names = {
      en: ["less than", "equal to", "greater than"],
      hu: ["kisebb, mint", "egyenlő", "nagyobb, mint"],
    }[lang];
    await page
      .getByRole("button", { name: names[x < y ? 0 : x === y ? 1 : 2] as string, exact: true })
      .click();
    return;
  }
  const n = solve(line);
  await typeNumber(page, n !== null && Number.isFinite(n) ? n : 0, lang);
}

const PLAY: Record<string, (page: Page, lang: "en" | "hu") => Promise<void>> = {
  async fortune(page, lang) {
    await page.locator('[data-act="g:risk"][data-risk="low"]').click();
    await answerAny(page, lang);
    await expect(page.locator('[data-act="g:risk"]').first()).toBeVisible();
    await expect(page.locator(".kind").first()).toContainText("2");
  },
  async archipelago(page, lang) {
    await page.locator('[data-act="g:roll"]').click();
    await answerAny(page, lang);
    await expect(page.locator('[data-act="g:roll"]')).toBeVisible();
    await expect(page.locator(".track .sq.on, .track .sq[aria-current]").first()).toBeAttached();
  },
  async detectives(page) {
    await expect(page.locator('[data-act="g:field"]')).toHaveCount(6);
    for (let i = 0; i < 6; i++) await page.locator('[data-key="1"]').click();
    await page.locator("[data-act=submit]").click();
    await expect(page.locator('[data-act="g:field"]')).toHaveCount(6);
  },
  async conquest(page, lang) {
    await page.locator('[data-act="g:level"][data-d="easy"]').click();
    await answerAny(page, lang);
    // A right answer opens the map to choose a tile; a miss moves straight on to round 2.
    const tile = page.locator('[data-act="g:tile"]:not([disabled]), [data-act="g:pass"]');
    const round2 = page.locator(".kind").filter({ hasText: /\b2\b/ });
    await tile.or(round2).first().waitFor();
    if ((await tile.count()) > 0) await tile.first().click();
    await expect(page.locator(".kind").first()).toContainText("2");
  },
  async tricks(page, lang) {
    await page.locator('[data-act="g:card"]').first().click();
    const line = await page
      .locator('[data-act="g:card"][aria-pressed=true] .eq')
      .first()
      .textContent();
    await typeNumber(page, solve((line ?? "").trim()) as number, lang);
    await expect(page.locator('[data-act="g:card"][aria-pressed=true]')).toHaveCount(0);
  },
};

const GAMES = ["fortune", "archipelago", "detectives", "conquest", "tricks"] as const;

for (const lang of ["en", "hu"] as const) {
  for (const game of GAMES) {
    test(`a child plays ${game} alone in ${lang}`, async ({ browser }) => {
      const kid = await open(browser, { width: 390, height: 800 });
      const { page } = kid;
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await toMenu(page, lang);
      await page.locator(`[data-act=game][data-game="${game}"]`).click();
      if (game === "detectives") await page.locator("[data-act=startTable]").click();
      else if ((await page.locator("[data-act=startTable]").count()) > 0)
        await page.locator("[data-act=startTable]").click();
      await page.waitForSelector(".table, .tablehead, [data-act=submit], [data-act^='g:']");
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${game}-${lang}.png` });
      await (PLAY[game] as (typeof PLAY)[string])(page, lang);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${game}-${lang}-after.png` });
      expect(errors).toEqual([]);
      await kid.context.close();
    });
  }
}

test("a host runs Maths Conquest for two kids and sees their table on the shared screen", async ({
  browser,
}) => {
  const host = await open(browser, { width: 1280, height: 800, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.waitForSelector(".bigcode");
  const code = ((await host.page.locator(".bigcode").getAttribute("aria-label")) ?? "")
    .split(": ")[1]
    ?.replace(/ /g, "") as string;
  const kids = [];
  for (let i = 0; i < 2; i++) {
    const kid = await open(browser, { width: 390, height: 800 });
    await kid.page.locator("[data-act=join]").click();
    await kid.page.locator("[data-code]").fill(code);
    await kid.page.locator("[data-act=knock]").click();
    kids.push(kid);
  }
  await expect(host.page.locator(".knocks li")).toHaveCount(2);
  await host.page.locator("[data-act=admitAll]").click();
  for (const k of kids) await expect(k.page.locator(".sticker").first()).toBeVisible();

  await host.page.locator('[data-act=game][data-v="conquest"]').click();
  await host.page.locator('[data-act=mode][data-v="same-questions"]').click();
  await host.page.locator("[data-act=start]").click();
  for (const k of kids)
    await k.page.locator('[data-act="g:level"]').first().waitFor({ timeout: 15_000 });
  if (SHOTS) {
    await kids[0]?.page.screenshot({ path: `${SHOTS}/arena-kid.png` });
    await host.page.screenshot({ path: `${SHOTS}/arena-host.png` });
  }
  // The first child to pick a card waits until the other has picked. Its cards are disabled only until the host
  // acknowledges the pick, so the check reads the waiting view that replaces them.
  const [first, second] = kids.map((k) => k.page) as [Page, Page];
  await first.locator('[data-act="g:level"][data-d="easy"]').click();
  await expect(
    first.getByRole("heading", { name: strings.en["conquest.waiting"], exact: true }),
  ).toBeVisible();
  await expect(first.locator('[data-act="g:level"]')).toHaveCount(0);
  await second.locator('[data-act="g:level"][data-d="easy"]').click();
  for (const k of kids) await expect(k.page.locator(".eq").first()).toBeVisible();
  await expect(host.page.locator(".tcard")).toHaveCount(1);
  expect(await host.page.locator(".tcard").innerText()).not.toMatch(/\?/);
  for (const k of kids) await k.context.close();
  await host.context.close();
});
