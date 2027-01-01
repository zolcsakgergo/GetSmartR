import { expect, type Page, test } from "@playwright/test";
import { defaultCatalog, t, WARMUP_QUESTIONS } from "../packages/core/src/index.ts";
import { toHome } from "./support/picker.ts";
import { answer, open } from "./support/screens.ts";

// Intent: a How to play page that explains each game in detail with drawings (how to play, its goal, the maths it
// covers) in English and Hungarian, covering every playable game.
const WORDS = {
  en: {
    title: "How to play",
  },
  hu: {
    title: "Így játssz",
  },
};
const PLAYABLE = [
  "sprint",
  "race",
  "survival",
  "fortune",
  "archipelago",
  "detectives",
  "conquest",
  "tricks",
  "bingo",
  "pinit",
  "balance",
  "pyramid",
  "product4",
  "tug",
  "target",
  "nap",
  "gulp",
  "reef",
  "juggle",
  "zoo",
] as const;

/** Page errors, CSP refusals and requests for the How to play chunk. */
function watch(page: Page) {
  const problems: string[] = [];
  const helpChunks: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => {
    if (/content security policy/i.test(m.text())) problems.push(m.text());
  });
  page.on("request", (r) => {
    if (/\/assets\/help-[^/]+\.js$/.test(r.url())) helpChunks.push(r.url());
  });
  return { problems, helpChunks };
}

for (const lang of ["en", "hu"] as const) {
  test(`How to play explains each game with drawings in ${lang}`, async ({ browser }) => {
    const { page, context } = await open(browser, { width: 390, height: 844 });
    const { problems, helpChunks } = watch(page);
    if (lang === "hu") await page.locator('[data-lang="hu"]').click();
    expect(helpChunks).toEqual([]);
    await page.locator("[data-act=help]").click();
    await expect(page.locator("h1")).toHaveText(WORDS[lang].title);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    expect(helpChunks).toHaveLength(1);

    for (const id of ["warmup", ...PLAYABLE]) {
      const section = page.locator(`section[aria-labelledby="h-${id}"]`);
      await expect(section.locator("p.lead")).not.toBeEmpty();
      await expect(section.locator("svg[role=img]")).toHaveAttribute("aria-label", /\S/);
      expect(await section.locator("ol.steps > li").count()).toBeGreaterThan(0);
    }
    for (const id of PLAYABLE)
      await expect(page.locator(`#h-${id}`)).toHaveText(t(lang, `game.${id}`));

    const skills = page.locator('section[aria-labelledby="h-maths"] .skill > span:first-child');
    expect((await skills.allTextContents()).sort()).toEqual(
      defaultCatalog.skills.map((s) => t(lang, `skill.${s.id}`)).sort(),
    );

    const text = await page.locator(".help").innerText();
    const labels = await page
      .locator(".help [aria-label]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")).join(" "));
    expect(`${text} ${labels}`).not.toMatch(/[{}]|undefined|NaN/);

    const other = lang === "en" ? "hu" : "en";
    await page.locator(`[data-lang="${other}"]`).click();
    await expect(page.locator("h1")).toHaveText(WORDS[other].title);

    await page.locator("[data-act=back]").first().click();
    await expect(page.locator(".home")).toBeVisible();
    expect(problems).toEqual([]);
    await context.close();
  });
}

test("Home's arrows and list reach every game, and How to play keeps the chosen one", async ({
  browser,
}) => {
  // Wide enough for the arrows, which phones swap for swiping.
  const { page, context } = await open(browser, { width: 800, height: 844 });
  await toHome(page);
  const jump = page.locator("[data-pick]");
  await expect(jump).toHaveValue("sprint");
  const prev = page.getByRole("button", { name: "Previous game" });
  await prev.click();
  await expect(jump).toHaveValue("zoo");
  await expect(prev).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(
    `Zoo Escape, Adventure · ${PLAYABLE.length} of ${PLAYABLE.length}`,
  );
  await prev.press("ArrowRight");
  await expect(jump).toHaveValue("sprint");
  await expect(prev).toBeFocused();
  const offered = await jump
    .locator("option")
    .evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value));
  expect([...offered].sort()).toEqual([...PLAYABLE].sort());
  await jump.selectOption("tug");
  await page.locator("[data-act=help]").click();
  await expect(page.locator("h1")).toHaveText(WORDS.en.title);
  await page.locator('[data-fid="back-end"]').click();
  await expect(jump).toHaveValue("tug");
  await context.close();
});

// Intent: the chosen game and the guide load on demand without replacing a later choice.
test("Home reports a failed Play load and ignores an earlier Help request", async ({ browser }) => {
  const { page, context } = await open(browser);
  let release = () => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const guide = /\/assets\/help-[^/]+\.js$/;
  await page.route(guide, async (route) => {
    await hold;
    await route.continue();
  });
  await page.route(/\/assets\/practice-[^/]+\.js$/, (route) => route.abort());
  const pending = page.waitForRequest(guide);
  await page.locator("[data-act=help]").click();
  const earlier = (await pending).url();
  try {
    await page.locator(".loading [data-back]").click();
    await page.locator('[data-game="sprint"] [data-act=useGame]').click();
    await expect(page.getByRole("alert")).toContainText(
      "It did not arrive. Check your connection.",
    );
  } finally {
    release();
  }
  await page.evaluate((url) => import(url).then(() => undefined), earlier);
  await page.locator(".loading [data-back]").click();
  await expect(page.locator(".home")).toBeVisible();
  await expect(page.locator(".help")).toHaveCount(0);
  await context.close();
});
