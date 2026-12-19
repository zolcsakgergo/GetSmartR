import { expect, type Page, test } from "@playwright/test";
import { defaultCatalog, t, WARMUP_QUESTIONS } from "../packages/core/src/index.ts";
import { answer, open } from "./support/screens.ts";

// Intent: a How to play page that explains each game in detail with drawings (how to play, its goal, the maths it
// covers) in English and Hungarian, covering the games already playable and naming those still coming.
const WORDS = {
  en: {
    title: "How to play",
    soon: "Coming soon",
    coming: ["Team play", "Product Four", "Tug of War", "Hit the Target"],
  },
  hu: {
    title: "Így játssz",
    soon: "Hamarosan",
    coming: ["Csapatjáték", "Szorzatnégyes", "Kötélhúzás", "Célba talál"],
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
  test(`How to play explains each game with drawings in ${lang} and names the games still coming`, async ({
    browser,
  }) => {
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

    const soon = page.locator("ul.soon > li");
    await expect(soon.locator("h3")).toHaveText(WORDS[lang].coming);
    await expect(soon.locator(".tag")).toHaveText(WORDS[lang].coming.map(() => WORDS[lang].soon));
    await expect(page.locator('section[aria-labelledby="h-soon"] ol')).toHaveCount(0);

    const text = await page.locator(".help").innerText();
    const labels = await page
      .locator(".help [aria-label]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")).join(" "));
    expect(`${text} ${labels}`).not.toMatch(/[{}]|undefined|NaN/);

    const other = lang === "en" ? "hu" : "en";
    await page.locator(`[data-lang="${other}"]`).click();
    await expect(page.locator("h1")).toHaveText(WORDS[other].title);
    await expect(page.locator("#h-soon")).toHaveText(WORDS[other].soon);

    await page.locator("[data-act=back]").first().click();
    await expect(page.locator(".home")).toBeVisible();
    expect(problems).toEqual([]);
    await context.close();
  });
}

test("How to play explains every game the practice menu offers, and Back returns to the menu", async ({
  browser,
}) => {
  const { page, context } = await open(browser, { width: 390, height: 844 });
  await page.locator("[data-act=practise]").click();
  await page.locator("[data-act=warmup]").click();
  for (let i = 0; i < WARMUP_QUESTIONS; i++) {
    await page.waitForSelector(".eq");
    await answer(page);
  }
  const offered = await page
    .locator('.game[data-fid^="g-"]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.fid?.slice(2)));
  expect(offered.length).toBeGreaterThan(0);
  await page.locator("[data-act=help]").click();
  await expect(page.locator("h1")).toHaveText(WORDS.en.title);
  for (const id of offered) {
    const section = page.locator(`section[aria-labelledby="h-${id}"]`);
    await expect(section.locator("ol.steps > li").first()).toBeVisible();
    await expect(section.locator("svg[role=img]")).toHaveAttribute("aria-label", /\S/);
  }
  await page.locator("[data-act=back]").last().click();
  await expect(page.locator('[data-act=game][data-game="sprint"]')).toBeVisible();
  await context.close();
});
