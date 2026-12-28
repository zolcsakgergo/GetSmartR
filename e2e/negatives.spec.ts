import { expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen } from "./support/screens.ts";

/** The value of a mixed-step line such as "−((10 − 47) × 28) = ?", worked out from the text a child reads. */
function answerTo(line: string): number {
  const sum = line.replace(/ = \?$/, "").replaceAll("²", "**2");
  const js = sum.replaceAll("−", "-").replaceAll("×", "*").replaceAll("÷", "/");
  if (!/^[-+*/() 0-9]+$/.test(js)) throw new Error(`Cannot read ${line}`);
  return Number(new Function(`return ${js}`)());
}

/**
 * Answers sums as `enter` types them until the game has called a negative answer right. The others are answered one too
 * high, so nobody wins the round before a negative one comes.
 */
async function answersNegative(page: Page, enter: (value: number) => Promise<void>) {
  for (;;) {
    // Sprint holds a child who was wrong for a moment, and Enter does nothing until its note has gone.
    await expect(page.getByText("Take a breath, then try the next one.")).toBeHidden();
    const line = ((await page.locator(".eq").first().textContent()) ?? "").trim();
    const value = answerTo(line);
    const minus = page.getByRole("button", { name: "−", exact: true });
    // The key is on every sum's pad, so it never tells a child which answers are negative.
    await expect(minus, line).toBeVisible();
    await enter(value < 0 ? value : value + 1);
    await expect(page.locator(value < 0 ? ".fb.good" : ".fb.bad"), line).toBeVisible();
    if (value < 0) return;
    await expect(page.locator(".eq").first()).not.toHaveText(line);
  }
}

const onPad = (page: Page) => async (value: number) => {
  for (const key of String(value).replace("-", "−"))
    await page.locator(`[data-key="${key}"]`).click();
  await page.locator("[data-act=submit]").click();
};
const onKeyboard = (page: Page) => async (value: number) => {
  await page.keyboard.type(String(value));
  await page.keyboard.press("Enter");
};

// Source: Tug of War and Sprint asked for negative answers that neither the pad nor the keyboard could type. Between
// them the two games draw both answer screens: a child's own run, and a table game's.
for (const game of ["sprint", "tug"])
  test(`children in a class ${game} type negative answers on the pad and on the keyboard`, async ({
    browser,
  }) => {
    const { page: host, context } = await open(browser, { width: 1280, height: 800 });
    await host.locator("[data-act=host]").click();
    await host.waitForSelector(".bigcode");
    const code = ((await host.locator(".bigcode").getAttribute("aria-label")) ?? "")
      .split(": ")[1]
      ?.replace(/ /g, "") as string;
    const kids: Screen[] = [];
    for (const width of [390, 1280]) {
      const kid = await open(browser, { width, height: 800 });
      await kid.page.locator("[data-act=join]").click();
      await kid.page.locator("[data-code]").fill(code);
      await kid.page.locator("[data-act=knock]").click();
      kids.push(kid);
    }
    await expect(host.locator(".knocks li")).toHaveCount(2);
    await host.locator("[data-act=admitAll]").click();

    await hostGame(host, game);
    await host.locator('[data-act=mode][data-v="same-questions"]').click();
    await host.locator("[data-fid=skills-sum]").click();
    const ticked = host.locator("[data-skill]:checked");
    while ((await ticked.count()) > 0) await ticked.first().click();
    await host.locator('[data-skill="expr.steps"]').check();
    await host.getByLabel("Level for everyone").selectOption({ label: "Level 4" });
    await host.locator("[data-act=start]").click();

    const [phone, laptop] = kids.map((k) => k.page) as [Page, Page];
    for (const page of [phone, laptop]) await expect(page.locator(".eq")).toBeVisible();
    await answersNegative(phone, onPad(phone));
    await answersNegative(laptop, onKeyboard(laptop));

    for (const k of kids) await k.context.close();
    await context.close();
  });
