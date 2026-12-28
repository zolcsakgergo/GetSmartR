import { type Browser, expect, type Page, test, type WebSocketRoute } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { answer, open } from "./support/screens.ts";

// Source: the whole-app usability findings on coming back to an arena. A reload, Back or the logo left people on Home
// without a word about the running round, the teacher's setup was lost on a reload, and a dropped teacher was not told.

/** A teacher with one child let in, and the teacher's way to the relay, which the test can cut and give back. */
async function arena(browser: Browser) {
  const host = await open(browser, { width: 1280, clipboard: true });
  const relay: { down: boolean; socket?: WebSocketRoute } = { down: false };
  await host.page.routeWebSocket(/\/arena\//, (socket) => {
    if (relay.down) return void socket.close();
    socket.connectToServer();
    relay.socket = socket;
  });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kid = await open(browser, { path: link });
  await kid.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(1);
  await host.page.locator("[data-act=admitAll]").click();
  const close = async () => {
    await host.context.close();
    await kid.context.close();
  };
  return { host: host.page, kid: kid.page, relay, close };
}

const mode = (page: Page) => page.locator('[data-act=mode][data-v="own-level"]');

async function startSprint(host: Page, kid: Page): Promise<void> {
  await hostGame(host, "sprint");
  await mode(host).click();
  await host.locator("[data-act=start]").click();
  await expect(kid.locator(".eq")).toBeVisible({ timeout: 15_000 });
}

test("the teacher's setup is still there after a reload", async ({ browser }) => {
  const room = await arena(browser);
  await hostGame(room.host, "balance");
  await mode(room.host).click();
  await expect(mode(room.host)).toHaveAttribute("aria-pressed", "true");
  const chosen = await room.host.locator(".pick-confirmed h2").innerText();
  await room.host.reload();
  await room.host.locator("[data-act=host]").click();
  await expect(room.host.locator(".pick-confirmed h2")).toHaveText(chosen);
  await expect(mode(room.host)).toHaveAttribute("aria-pressed", "true");
  await room.close();
});

test("a child who presses the logo or reloads in a round is asked, then offered the way back", async ({
  browser,
}) => {
  const room = await arena(browser);
  await startSprint(room.host, room.kid);
  await answer(room.kid);

  const asked: string[] = [];
  room.kid.once("dialog", (d) => {
    asked.push(d.type());
    void d.dismiss();
  });
  await room.kid.locator("[data-top=home]").click();
  await expect(room.kid.locator(".eq")).toBeVisible();

  room.kid.once("dialog", (d) => {
    asked.push(d.type());
    void d.accept();
  });
  await room.kid.locator("[data-top=home]").click();
  await room.kid.locator(".resume", { hasText: "Back to arena" }).click();
  await expect(room.kid.locator(".eq")).toBeVisible();

  room.kid.once("dialog", (d) => {
    asked.push(d.type());
    void d.accept();
  });
  await room.kid.reload();
  // The address still holds the join link, so the reload lands on its screen rather than Home.
  await room.kid.locator("[data-act=knock]").click();
  await expect(room.kid.locator(".eq")).toBeVisible();
  await answer(room.kid);
  expect(asked).toEqual(["confirm", "confirm", "beforeunload"]);
  await room.close();
});

test("a teacher who reloads or presses the logo in a round is offered the way back to it", async ({
  browser,
}) => {
  const room = await arena(browser);
  await startSprint(room.host, room.kid);
  room.host.once("dialog", (d) => void d.accept());
  await room.host.locator("[data-top=home]").click();
  await room.host.locator(".resume", { hasText: "Back to arena" }).click();
  await expect(room.host.locator("[data-act=start]")).toHaveCount(0);
  await room.host.reload();
  await room.host.locator(".resume", { hasText: "Back to arena" }).click();
  await expect(room.host.locator("[data-act=start]")).toHaveCount(0);
  await answer(room.kid);
  await room.close();
});

test("a teacher whose connection drops is told until it is back, with the class still there", async ({
  browser,
}) => {
  const room = await arena(browser);
  await expect(room.host.locator("[data-act=admit]")).toHaveCount(0);
  room.relay.down = true;
  await room.relay.socket?.close();
  const notice = room.host.locator(".linkdown");
  await expect(notice).toContainText("Trying to reconnect");
  room.relay.down = false;
  await expect(notice).toHaveCount(0);
  await startSprint(room.host, room.kid);
  await answer(room.kid);
  await room.close();
});
