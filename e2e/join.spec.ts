import { type Browser, expect, type Page, type Route, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open } from "./support/screens.ts";

// Findings 15 and 16 of the whole-app test: the five ways typing the class code went wrong, and damaged join links.

/** A child's phone on the join screen, reached as a child reaches it. */
async function joining(browser: Browser) {
  const kid = await open(browser, { width: 390, height: 664, clipboard: true });
  await kid.page.locator("[data-act=join]").click();
  return kid;
}

const code = (page: Page) => page.locator("[data-code]");

/** A teacher's arena, opened through the page: its code, and the link the Copy button shares. */
async function arena(browser: Browser) {
  const teacher = await open(browser, { width: 1280, height: 800, clipboard: true });
  await teacher.page.locator("[data-act=host]").click();
  await teacher.page.locator("[data-act=copy]").click();
  const link = new URL(await teacher.page.evaluate(() => navigator.clipboard.readText()));
  return { teacher, code: link.hash.split("/")[2] as string, hash: link.hash };
}

test("the join screen takes typing at once", async ({ browser }) => {
  const { page, context } = await joining(browser);
  await page.keyboard.type("abc");
  await expect(code(page)).toHaveValue("ABC");
  await context.close();
});

test("a code no arena can have says why", async ({ browser }) => {
  const { page, context } = await joining(browser);
  await code(page).click();
  await page.keyboard.type("abc");
  await page.keyboard.press("Enter");
  // The sentence is read by its place under the code: the page also speaks it through its live region.
  const why = page.locator("[data-why]");
  await expect(why).toHaveText("A code has 6 letters and numbers.");
  await page.keyboard.type("o");
  await expect(why).toHaveText("Codes never use O, 0, I, 1, L, S, U or V. Look again.");
  await page.keyboard.press("Backspace");
  await expect(why).toBeHidden();
  await context.close();
});

for (const pasted of ["ABC DEF", "ABC-DEF", " ABCDEF", "A B C D E F"]) {
  test(`a code pasted as "${pasted}" arrives whole`, async ({ browser }) => {
    const { page, context } = await joining(browser);
    await page.evaluate((text) => navigator.clipboard.writeText(text), pasted);
    await code(page).click();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(code(page)).toHaveValue("ABCDEF");
    await context.close();
  });
}

test("a letter corrected in the middle of the code stays there", async ({ browser }) => {
  const { page, context } = await joining(browser);
  await code(page).click();
  await page.keyboard.type("ABCDEF");
  for (const key of ["ArrowLeft", "ArrowLeft", "Backspace", "Backspace"])
    await page.keyboard.press(key);
  await page.keyboard.type("xy");
  await expect(code(page)).toHaveValue("ABXYEF");

  // A press on the second tile picks that letter.
  const tile = await page.locator("[data-tiles] span").nth(1).boundingBox();
  await page.mouse.click((tile?.x ?? 0) + (tile?.width ?? 0) / 2, (tile?.y ?? 0) + 10);
  await page.keyboard.type("z");
  await expect(code(page)).toHaveValue("AZXYEF");
  // A seventh letter typed into a full code pushes none of the six out.
  await page.keyboard.type("q");
  await expect(code(page)).toHaveValue("AZXYEF");
  await context.close();
});

test("Try again keeps the code", async ({ browser }) => {
  const room = await arena(browser);
  const { page, context } = await joining(browser);
  await code(page).fill(room.code);
  await page.locator("[data-act=knock]").click();
  await room.teacher.page.locator("[data-act=decline]").click();
  await page.locator("[data-act=again]").click();
  await expect(code(page)).toHaveValue(room.code);
  await expect(page.locator("[data-act=knock]")).toBeEnabled();
  await context.close();
  await room.teacher.context.close();
});

test("a join link that was cut says so and keeps what it can", async ({ browser }) => {
  const key = "k".repeat(43);
  for (const [hash, kept] of [
    [`#/join/ABCDEF/${key.slice(3)}`, "ABCDEF"],
    ["#/join/ABCDEF", "ABCDEF"],
    [`#/join/ABCDEF/${key}.`, "ABCDEF"],
    ["#/join/ABC", ""],
  ] as const) {
    const { page, context } = await open(browser, { path: `/${hash}` });
    await expect(page.getByRole("alert")).toContainText("This link is broken.");
    await expect(code(page)).toHaveValue(kept);
    await context.close();
  }
});

test("a join link with a wrong key says so, and the code still gets the child to the teacher", async ({
  browser,
}) => {
  const room = await arena(browser);
  // One character in the middle of the key is changed: the last one carries bits the key does not use.
  const at = room.hash.length - 20;
  const wrong = `${room.hash.slice(0, at)}${room.hash[at] === "A" ? "B" : "A"}${room.hash.slice(at + 1)}`;
  const { page, context } = await open(browser, { path: `/${wrong}` });
  await page.locator("[data-act=knock]").click();
  await expect(page.getByRole("alert")).toContainText("This link is broken.");
  await expect(code(page)).toHaveValue(room.code);
  await page.locator("[data-act=knock]").click();
  await expect(room.teacher.page.locator("[data-act=admit]")).toHaveCount(1);
  await context.close();
  await room.teacher.context.close();
});

// Source: the ask that the round view loads after Home instead of with it, and that a slow or failed load of it never
// leaves a child on an empty screen.

/** A child's phone on a join link, with every fetch of the round view handed to `onView`. */
async function invited(browser: Browser, onView: (route: Route) => unknown) {
  const room = await arena(browser);
  const context = await browser.newContext({ viewport: { width: 390, height: 664 } });
  const page = await context.newPage();
  const fetched: string[] = [];
  await page.route(/\/assets\/play-[^/]+\.js$/, (route) => {
    fetched.push(route.request().url());
    return onView(route);
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  expect(fetched).toEqual([]);
  await page.goto(`/${room.hash}`);
  await expect.poll(() => fetched.length).toBe(1);
  /** Lets the child in and starts a Sprint, then looks for its first question. */
  const play = async () => {
    const teacher = room.teacher.page;
    await teacher.locator("[data-act=admitAll]").click();
    await hostGame(teacher, "sprint");
    await teacher.locator("[data-v=same-questions]").click();
    await teacher.locator("[data-act=start]").click();
    await expect(page.locator(".eq")).toBeVisible({ timeout: 10_000 });
    await context.close();
    await room.teacher.context.close();
  };
  return { page, teacher: room.teacher.page, play };
}

test("Home does without the round view, and a knock waits for a slow one", async ({ browser }) => {
  let arrive = () => {};
  const held = new Promise<void>((done) => {
    arrive = done;
  });
  const { page, teacher, play } = await invited(browser, async (route) => {
    await held;
    await route.continue();
  });
  const knock = page.locator("[data-act=knock]");
  await knock.click();
  // Intent (the approved loading plan): a download is not called connecting, and the knock waits for it.
  await expect(page.locator(".loading")).toContainText("Getting it ready");
  // Long enough for a knock that did not wait to have reached the teacher.
  await page.waitForTimeout(1_000);
  await expect(teacher.locator("[data-act=admit]")).toHaveCount(0);
  arrive();
  await play();
});

test("leaving Join while the round view downloads cancels the knock", async ({ browser }) => {
  let release = () => {};
  let viewUrl = "";
  const held = new Promise<void>((done) => {
    release = done;
  });
  const { page, teacher } = await invited(browser, async (route) => {
    viewUrl = route.request().url();
    await held;
    await route.continue();
  });
  const sockets: string[] = [];
  page.on("websocket", (socket) => sockets.push(socket.url()));
  await page.locator("[data-act=knock]").click();
  await expect(page.locator(".loading")).toBeVisible();
  await page.locator('[data-top="home"]').click();
  await expect(page.locator(".home")).toBeVisible();
  release();
  await page.evaluate(async (url) => {
    await import(url);
  }, viewUrl);
  await page.waitForEvent("websocket", { timeout: 2_000 }).catch(() => undefined);
  expect(sockets).toEqual([]);
  await expect(teacher.locator("[data-act=admit]")).toHaveCount(0);
  await page.context().close();
  await teacher.context().close();
});

test("a round view that will not load says so, and another try sends the one knock", async ({
  browser,
}) => {
  let down = true;
  const { page, teacher, play } = await invited(browser, (route) =>
    down ? route.abort() : route.continue(),
  );
  await page.locator("[data-act=knock]").click();
  await expect(page.getByRole("alert")).toContainText("It did not arrive. Check your connection.");
  await expect(teacher.locator("[data-act=admit]")).toHaveCount(0);
  down = false;
  await page.locator("[data-retry]").click();
  await expect(teacher.locator("[data-act=admit]")).toHaveCount(1);
  await play();
});
