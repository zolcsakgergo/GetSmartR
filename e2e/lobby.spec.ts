// The asks these journeys serve, from a walk through the whole app on a computer and a phone: Tug of War offers no
// printed cards and leaves other games' round length alone; Let everyone in, why Start is off and the maths list are
// easy to find; long game names fit a phone lobby; Detectives lists each mission once under clear labels; and a
// refused copy of the join link says so.
import { type Browser, expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen } from "./support/screens.ts";

async function lobby(browser: Browser, width: number, height: number, lang: "en" | "hu" = "en") {
  const host = await open(browser, { width, height });
  if (lang === "hu") await host.page.locator('[data-lang="hu"]').click();
  await host.page.locator("[data-act=host]").click();
  const label = await host.page.locator(".bigcode").getAttribute("aria-label");
  const code = (label?.split(": ")[1] ?? "").replace(/ /g, "");
  return { host, code };
}

test("Tug of War offers no printed cards and each game keeps its own round length", async ({
  browser,
}) => {
  const { host } = await lobby(browser, 1280, 720);
  const { page } = host;
  const minutes = page.locator("#minutes");

  await hostGame(page, "conquest");
  await page.locator("#source").selectOption("printed");
  await minutes.selectOption("5");

  await hostGame(page, "tug");
  await expect(minutes).toHaveValue("3");
  await expect(page.locator("#source")).toHaveCount(0);
  await minutes.selectOption("10");

  await hostGame(page, "conquest");
  await expect(minutes).toHaveValue("5");
  await expect(page.locator("#source")).toHaveValue("printed");
  await hostGame(page, "tug");
  await expect(minutes).toHaveValue("10");
  await host.context.close();
});

test("with twelve children knocking, Let everyone in is on a laptop screen", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { host, code } = await lobby(browser, 1366, 768);
  const kids: Screen[] = [];
  for (let i = 0; i < 12; i++) {
    const kid = await open(browser);
    await kid.page.locator("[data-act=join]").click();
    await kid.page.locator("[data-code]").fill(code);
    await kid.page.locator("[data-act=knock]").click();
    kids.push(kid);
  }
  await expect(host.page.locator(".knocks li")).toHaveCount(12);
  await host.page.evaluate(() => scrollTo(0, 0));
  await expect(host.page.getByRole("button", { name: "Let everyone in" })).toBeInViewport({
    ratio: 1,
  });
  for (const s of [...kids, host]) await s.context.close();
});

for (const lang of ["en", "hu"] as const) {
  test(`a phone lobby shows why Start is off, and Maths reads as a button (${lang})`, async ({
    browser,
  }) => {
    const { host } = await lobby(browser, 390, 664, lang);
    const why = host.page.locator("#why");
    await expect(why).not.toBeEmpty();
    await expect(why).toBeInViewport({ ratio: 1 });

    const maths = host.page.locator("[data-fid=skills-sum]");
    await expect(maths).toHaveCSS("border-top-style", "solid");
    await expect(maths).not.toHaveCSS("border-top-width", "0px");
    await host.context.close();
  });

  test(`Detectives lists each mission once and names its settings apart (${lang})`, async ({
    browser,
  }) => {
    const { host } = await lobby(browser, 1280, 720, lang);
    await hostGame(host.page, "detectives");
    const missions = Array.from({ length: 10 }, (_, i) =>
      lang === "en" ? `Mission ${i + 1}` : `${i + 1}. küldetés`,
    );
    await expect(host.page.locator("#mission option")).toHaveText(missions);
    const labels = await host.page.locator(".setup .lbl").allTextContents();
    expect(labels).toEqual([...new Set(labels)]);
    await host.context.close();
  });
}

/** The words of the chosen game's name that the page broke over two lines. */
const brokenWords = (page: Page) =>
  page.locator(".pick-confirmed h2").evaluate((heading) => {
    const text = heading.firstChild as Text;
    return [...(text.textContent ?? "").matchAll(/\S+/g)]
      .filter((word) => {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
      })
      .map((word) => word[0]);
  });

// The games with the longest single words in either language.
const LONG_NAMES = ["zoo", "juggle", "reef", "archipelago", "detectives", "product4"];

for (const lang of ["en", "hu"] as const) {
  test(`long game names keep their words whole in a narrow phone lobby (${lang})`, async ({
    browser,
  }) => {
    const { host } = await lobby(browser, 320, 700, lang);
    for (const game of LONG_NAMES) {
      await hostGame(host.page, game);
      expect(await brokenWords(host.page), game).toEqual([]);
    }
    await host.context.close();
  });
}

test("a refused copy of the join link says so on the page", async ({ browser }) => {
  const { host } = await lobby(browser, 390, 664);
  await host.page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
  });
  await host.page.locator("[data-act=copy]").click();
  await expect(
    host.page
      .locator(".join-card")
      .getByText("The link could not be copied. The class can scan the QR code instead."),
  ).toBeVisible();
  await host.context.close();
});
