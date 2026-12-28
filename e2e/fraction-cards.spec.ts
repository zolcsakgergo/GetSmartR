import { expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen } from "./support/screens.ts";

/** The green pack's two cards that ask for a fraction, by the decimal each shows in English or Hungarian. */
const FRACTIONS: Record<string, string> = { "0.375": "3/8", "0.84": "21/25" };

const key = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Rolls until both fraction cards have come, answering those right with `enter` and missing every other card. */
async function answersFractions(page: Page, enter: (text: string) => Promise<void>) {
  const roll = page.locator('[data-act="g:roll"]');
  const left = new Set(Object.values(FRACTIONS));
  while (left.size > 0) {
    await roll.click();
    const line = (await page.locator(".eq").textContent()) ?? "";
    const decimal = /as a fraction|törtként/.test(line) && /\d+[.,]\d+/.exec(line)?.[0];
    const answer = decimal && FRACTIONS[decimal.replace(",", ".")];
    // A slash on any other card would take the decimal key away from a child who needs it.
    await expect(key(page, "/"), line).toHaveCount(answer ? 1 : 0);
    await enter(answer || "1");
    await expect(roll, line).toBeVisible();
    if (answer) left.delete(answer);
  }
}

const onPad = (page: Page) => async (text: string) => {
  for (const c of text) await key(page, c).click();
  await page.locator("[data-act=submit]").click();
};
const onKeyboard = (page: Page) => async (text: string) => {
  // Firefox opens its quick find on a slash the page has not claimed. Tests run in Chromium, so they ask for the claim.
  const claimed = page.evaluate(
    () =>
      new Promise<boolean>((done) => {
        addEventListener("keydown", (e) => {
          if (e.key === "/" || e.key === "Enter") done(e.key === "Enter" || e.defaultPrevented);
        });
      }),
  );
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  expect(await claimed, `${text} typed without leaving the slash to the browser`).toBe(true);
};

// Source: two printed Archipelago cards asked for a fraction while the pad and the keyboard offered no slash, so no
// answer a child could type was right.
test("children answer the printed Archipelago cards that ask for a fraction on the pad and on the keyboard", async ({
  browser,
}) => {
  const { page: host, context } = await open(browser, { width: 1280, height: 800 });
  await host.locator("[data-act=host]").click();
  await host.waitForSelector(".bigcode");
  const code = ((await host.locator(".bigcode").getAttribute("aria-label")) ?? "")
    .split(": ")[1]
    ?.replace(/ /g, "") as string;
  const join = async (width: number, lang: "en" | "hu"): Promise<Screen> => {
    const kid = await open(browser, { width, height: 800 });
    await kid.page.locator(`[data-lang="${lang}"]`).click();
    await kid.page.locator("[data-act=join]").click();
    await kid.page.locator("[data-code]").fill(code);
    await kid.page.locator("[data-act=knock]").click();
    return kid;
  };
  const kids = await Promise.all([join(390, "en"), join(1280, "hu")]);
  await expect(host.locator(".knocks li")).toHaveCount(2);
  await host.locator("[data-act=admitAll]").click();

  await hostGame(host, "archipelago");
  await host.locator("#source").selectOption("printed");
  await host.locator("#pack").selectOption("GREEN");
  await host.locator('[data-act=mode][data-v="same-questions"]').click();
  // This seed deals both fraction cards by the third turn. Any seed deals them in the end, after up to 30 turns.
  await host.evaluate(() => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (a) => {
      if (!(a instanceof Uint8Array) || a.length !== 8) return random(a);
      a.set([0, 0, 0, 0, 0, 0, 3, 0x81]);
      return a;
    };
  });
  await host.locator("[data-act=start]").click();

  const [phone, laptop] = kids.map((k) => k.page) as [Page, Page];
  await Promise.all([
    answersFractions(phone, onPad(phone)),
    answersFractions(laptop, onKeyboard(laptop)),
  ]);

  // Every other card was missed on purpose, so the two right answers each child is credited with are the fractions.
  await host.locator("[data-act=stop]").click();
  await host.getByRole("button", { name: "Stop the round" }).last().click();
  for (const { page } of kids) await expect(page.locator(".facts dd").first()).toHaveText("2");

  for (const k of kids) await k.context.close();
  await context.close();
});
