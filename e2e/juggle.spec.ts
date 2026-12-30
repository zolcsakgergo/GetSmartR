import { expect, type Page, test } from "@playwright/test";
import { hostGame, playGame, toHome } from "./support/picker.ts";
import { open, type Screen, solve } from "./support/screens.ts";

// Octo Juggle, as the approved plan describes it: typing any ball's answer throws it back up with a new sum and pays
// 1 point per ball in the air, every third throw adds a ball, a wrong answer is ink and the lowest ball shows its
// answer, a crab takes a landed ball, and it plays alone and in a Brain Arena with a class screen, in English and
// Hungarian, by touch and by keyboard, on a phone and a laptop. It is drawn in the Toy lagoon look picked from the
// drafts, and with reduced motion nothing but the sinking balls moves.

const WORDS = {
  en: {
    name: "Octo Juggle",
    speed: "Balls sink",
    any: "Any ball",
    points: (n: number) => `${n} points`,
    splat: (value: number, sum: string, right: number) =>
      `Splat! No ball makes ${value}. Look: ${sum} = ${right}`,
    saved: (sum: string, right: number) => `${sum} = ${right} · saved, no points this time`,
    crab: /^The crab took \d+ . \d+ = \d+$/,
    again: "Play again",
    best: (n: number) => `${n} balls up at once was your best.`,
    shut: "Back to the page",
    fill: "Fill the page",
    stamps: "1 of 20 stamps",
    next: "Zoo Escape",
  },
  hu: {
    name: "Polipzsonglőr",
    speed: "A labdák süllyednek",
    any: "Bármelyik labda",
    points: (n: number) => `${n} pont`,
    splat: (value: number, sum: string, right: number) =>
      `Loccs! Nincs ilyen eredményű labda: ${value}. Nézd: ${sum} = ${right}`,
    saved: (sum: string, right: number) => `${sum} = ${right} · megmentve, ezúttal pont nélkül`,
    crab: /^A rák elvitte: \d+ . \d+ = \d+$/,
    again: "Még egyszer",
    best: (n: number) => `Egyszerre legtöbb labda a levegőben: ${n}.`,
    shut: "Vissza az oldalra",
    fill: "Teljes oldal",
    stamps: "Pecsét: 1 / 20",
    next: "Szökés az állatkertből",
  },
};

/** The sums in the air, lowest first, as a screen reader gets them. */
const balls = (page: Page) => page.locator(".sea-balls li").allTextContents();
const sum = (text: string) => solve(`${text.split(" = ")[0]} = ?`) as number;

async function type(page: Page, value: number, keys: boolean) {
  if (keys) {
    await page.keyboard.type(String(value));
    await page.keyboard.press("Enter");
  } else {
    for (const ch of String(value)) await page.locator(`.sea [data-key="${ch}"]`).click();
    await page.locator('.sea [data-key="go"]').click();
  }
}

/** Answers the ball at `which` (0 is the lowest) and waits for its sum to leave the air. */
async function give(page: Page, which = 0, keys = false): Promise<string> {
  await expect(page.locator(".sea-balls li").first()).toBeAttached();
  const asked = (await balls(page))[which] as string;
  await type(page, sum(asked), keys);
  await expect.poll(async () => (await balls(page)).includes(asked)).toBe(false);
  return asked;
}

/** The paths of the sea pictures a page has been given. */
function pictures(page: Page): string[] {
  const got: string[] = [];
  page.on("response", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith("/sea/") && r.ok()) got.push(path);
  });
  return got;
}

const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

/** The sum's box and the whole pad are on the screen without scrolling. */
const reachable = async (page: Page) => {
  for (const at of ['.sea [data-key="go"]', '.sea [data-key="1"]', ".sea-ask output"])
    await expect(page.locator(at)).toBeInViewport({ ratio: 1 });
};

for (const lang of ["en", "hu"] as const)
  for (const [device, width, height] of [
    ["phone", 360, 640],
    ["laptop", 1280, 800],
  ] as const) {
    test(`a child juggles alone on a ${device} in ${lang}`, async ({ browser }) => {
      const say = WORDS[lang];
      const { context, page } = await open(browser, { width, height, clock: true });
      const bad: string[] = [];
      const sockets: string[] = [];
      page.on("pageerror", (e) => bad.push(String(e)));
      page.on("websocket", (w) => sockets.push(w.url()));
      await toHome(page, lang);
      await playGame(page, "juggle");
      await expect(page.locator(".sea-over h1")).toHaveText(say.name);
      await page.getByLabel(say.speed).selectOption("slow");
      await expect(page.locator(".sea-over [data-act=start]")).toBeInViewport({ ratio: 1 });
      await page.locator(".sea-over [data-act=start]").click();
      await expect(page.locator(".sea-over")).toBeHidden();
      await expect(page.locator("[data-fact]")).toHaveText(say.any);
      await reachable(page);
      await expect(page.locator(".sea-balls li")).toHaveCount(3);
      // Any ball, not only the lowest; 3 balls pay 3, and the third throw adds a fourth.
      await give(page, 2);
      await expect(page.locator(".sea-hud strong")).toHaveText(say.points(3));
      await give(page, 0, true);
      await give(page, 1, true);
      await expect(page.locator(".sea-hud strong")).toHaveText(say.points(9));
      await expect(page.locator(".sea-balls li")).toHaveCount(4);
      // A wrong answer: ink, and the lowest ball shows its answer, which then saves it for nothing.
      const low = (await balls(page))[0] as string;
      await type(page, 999, true);
      await expect(page.locator(".sea-hint")).toHaveText(say.splat(999, low, sum(low)));
      await expect(page.locator(".sea-balls li").first()).toHaveText(`${low} = ${sum(low)}`);
      await page.clock.fastForward(1600);
      await type(page, sum(low), false);
      await expect(page.locator(".sea-hint")).toHaveText(say.saved(low, sum(low)));
      await expect(page.locator(".sea-hud strong")).toHaveText(say.points(9));
      // Left alone, the balls sink and the crab takes them; the last is always replaced.
      await page.clock.runFor(33_000);
      await expect(page.locator(".sea-hint")).toHaveText(say.crab);
      await expect(page.locator(".sea-balls li")).toHaveCount(1);
      await fits(page);
      await page.clock.fastForward(120_000);
      await expect(page.locator(".sea-over h1")).toHaveText(say.points(9));
      await expect(page.locator(".sea-over .panel > p:not(.stamps)")).toHaveText(say.best(4));
      // A finished game earns its stamp and offers the next one, on a screen still wide enough for it.
      await expect(page.locator(".sea-over .stamps")).toHaveText(say.stamps);
      await expect(page.locator(".sea-over [data-next]")).toContainText(say.next);
      await fits(page);
      await expect(page.locator(".sea-over [data-act=start]")).toHaveText(say.again);
      await page.locator(".sea-over [data-act=start]").click();
      await expect(page.locator(".sea-hud strong")).toHaveText(say.points(0));
      expect(sockets).toEqual([]);
      expect(bad).toEqual([]);
      await context.close();
    });
  }

for (const motion of ["reduce", "no-preference"] as const)
  test(`the toy lagoon ${motion === "reduce" ? "holds still with reduced motion" : "drifts and sways"}`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, { width: 390, height: 780, clock: true });
    await page.emulateMedia({ reducedMotion: motion });
    const got = pictures(page);
    await toHome(page);
    await playGame(page, "juggle");
    await page.getByLabel(WORDS.en.speed).selectOption("slow");
    await page.locator(".sea-over [data-act=start]").click();
    // The count-in, then time for the pictures to be painted.
    await page.clock.runFor(4000);
    await page.waitForLoadState("networkidle");
    await page.clock.runFor(1000);
    // The bottom of the water: the octopus, its arms and the seabed, below the balls, which sink in any case.
    const seabed = () =>
      page.locator(".sea-stage canvas").evaluate((c: HTMLCanvasElement) => {
        const low = document.createElement("canvas");
        low.width = c.width;
        low.height = Math.floor(c.height * 0.3);
        low.getContext("2d")?.drawImage(c, 0, low.height - c.height);
        return low.toDataURL();
      });
    const before = await seabed();
    await page.clock.runFor(700);
    expect((await seabed()) === before).toBe(motion === "reduce");
    for (const name of ["juggle-back", "octopus", "arm"])
      expect(got).toContain(`/sea/toy/${name}.webp`);
    await context.close();
  });

test("a phone in English and a laptop in Hungarian juggle, and the class screen adds up their balls", async ({
  browser,
}) => {
  const host = await open(browser, { width: 1280, height: 800, clipboard: true, clock: true });
  const onClass = pictures(host.page);
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const path = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids: Screen[] = [
    await open(browser, { path, width: 360, height: 640, clock: true }),
    await open(browser, { path, width: 1280, height: 800, clock: true }),
  ];
  const [phone, laptop] = kids.map((k) => k.page) as [Page, Page];
  await laptop.locator('[data-lang="hu"]').click();
  await laptop.emulateMedia({ reducedMotion: "reduce" });
  const bad: string[] = [];
  for (const k of [host, ...kids]) k.page.on("pageerror", (e) => bad.push(e.message));
  for (const k of kids) await k.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(2);
  await host.page.locator("[data-act=admitAll]").click();
  await hostGame(host.page, "juggle");
  await host.page.locator("[data-v=own-level]").click();
  await host.page.getByRole("button", { name: "Slowly" }).click();
  await host.page.locator("[data-act=start]").click();
  for (const p of [phone, laptop]) await expect(p.locator(".sea-balls li")).toHaveCount(3);
  await reachable(phone);
  await reachable(laptop);
  const big = host.page.locator(".sea-class");
  await expect(big.locator("h1")).toHaveText("Octo Juggle");
  await expect(big.locator("header b")).toHaveText("6 balls in the air");
  for (const name of ["class-back", "octo"])
    await expect.poll(() => onClass).toContain(`/sea/toy/${name}.webp`);
  for (let i = 0; i < 3; i++) await give(phone);
  await expect(phone.locator(".sea-hud strong")).toHaveText("9 points");
  await expect(big.locator("header b")).toHaveText("7 balls in the air");
  await give(laptop, 0, true);
  await expect(laptop.locator(".sea-hud strong")).toHaveText("3 pont");
  await expect(phone.locator(".sea-chips span")).toHaveCount(2);
  await expect(phone.locator(".sea-chips .me")).toHaveText(/You ?9$/);
  // The cross gives the host their page back, and the button puts the class screen over it again.
  await host.page.getByRole("button", { name: WORDS.en.shut }).click();
  await expect(big).toHaveCount(0);
  await expect(host.page.locator(".scores").first()).toContainText("9 points");
  await host.page.getByRole("button", { name: WORDS.en.fill }).click();
  await expect(big.locator("header b")).toHaveText("7 balls in the air");
  for (const p of [phone, laptop, host.page]) await fits(p);
  for (const k of [host, ...kids]) await k.page.clock.fastForward(123_000);
  await expect(big).toHaveCount(0);
  for (const p of [phone, laptop]) await expect(p.locator(".sea")).toHaveCount(0);
  await expect(host.page.locator(".scores li")).toHaveCount(2);
  expect(bad).toEqual([]);
  for (const k of [host, ...kids]) await k.context.close();
});
