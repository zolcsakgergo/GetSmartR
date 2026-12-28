import { type Browser, expect, type Page, test, type WebSocketRoute } from "@playwright/test";
import { hostGame, playGame, toHome } from "./support/picker.ts";
import { answer, open } from "./support/screens.ts";

// Source: the whole-app usability findings on coming back to an arena. A reload, Back or the logo left people on Home
// without a word about the running round, the teacher's setup was lost on a reload, and a dropped teacher was not told.

interface Relay {
  /** No connection gets through. */
  down: boolean;
  /** Connections are left waiting, for the test to settle through `socket`. */
  held: boolean;
  /** What the page sends on a connection it already has waits here until `deliver`. */
  muted: boolean;
  deliver?: () => void;
  /** The relay answers that the room is gone. */
  gone: boolean;
  socket?: WebSocketRoute;
}

/** A page's way to the relay, which the test can cut, hold or have refuse. */
async function route(page: Page): Promise<Relay> {
  const relay: Relay = { down: false, held: false, muted: false, gone: false };
  await page.routeWebSocket(/\/arena\//, (socket) => {
    if (relay.down) return void socket.close();
    if (relay.gone) return void socket.close({ code: 4000, reason: "no-room" });
    if (!relay.held) {
      const server = socket.connectToServer();
      const waiting: (string | Buffer)[] = [];
      socket.onMessage((m) => void (relay.muted ? waiting.push(m) : server.send(m)));
      relay.deliver = () => {
        relay.muted = false;
        for (const m of waiting.splice(0)) server.send(m);
      };
    }
    relay.socket = socket;
  });
  return relay;
}

/** A teacher with one child let in. */
async function arena(browser: Browser) {
  const host = await open(browser, { width: 1280, clipboard: true });
  const relay = await route(host.page);
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kid = await open(browser, { path: link });
  const kidRelay = await route(kid.page);
  await kid.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(1);
  await host.page.locator("[data-act=admitAll]").click();
  const close = async () => {
    await host.context.close();
    await kid.context.close();
  };
  return { host: host.page, kid: kid.page, relay, kidRelay, close };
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
  // The address still holds the invitation; this tab's own seat there is offered on Home instead of its form.
  const back = room.kid.locator(".resume", { hasText: "Back to arena" });
  await expect(back).toBeVisible();
  await expect(room.kid.locator("[data-act=knock]")).toHaveCount(0);
  await back.click();
  await expect(room.kid.locator(".eq")).toBeVisible();

  // The same address arriving again in this page, as Back or Forward brings it, leaves the round alone.
  await room.kid.evaluate(() => dispatchEvent(new HashChangeEvent("hashchange")));
  await expect(room.kid.locator(".eq")).toBeVisible();
  await answer(room.kid);
  expect(asked).toEqual(["confirm", "confirm", "beforeunload"]);
  await room.close();
});

// Source: the reviewer's score choice: one confirmed score on both boards, even if it takes a moment.
test("a child's score is the teacher's, before and after a reload, while right or wrong is told at once", async ({
  browser,
}) => {
  const room = await arena(browser);
  await startSprint(room.host, room.kid);
  const score = room.kid.locator("[data-bind=score]");
  const points = room.host.locator("[data-live] .score .pts");
  room.kidRelay.muted = true;
  await answer(room.kid);
  await expect(room.kid.locator(".fb.good")).not.toContainText(/\d/);
  // Nothing has confirmed the answer yet, so there is no total to show for it.
  await expect(score).toHaveText(/^(0|–)$/);
  room.kidRelay.deliver?.();
  await expect(points).toHaveText(/^[1-9]/);
  const confirmed = (await points.innerText()).split(" ")[0] as string;
  await expect(score).toHaveText(confirmed);

  room.kid.once("dialog", (d) => void d.accept());
  await room.kid.reload();
  await room.kid.locator(".resume", { hasText: "Back to arena" }).click();
  await expect(score).toHaveText(confirmed);
  await room.close();
});

test("a teacher who reloads or presses the logo in a round is offered the way back to it", async ({
  browser,
}) => {
  const room = await arena(browser);
  await startSprint(room.host, room.kid);
  const title = room.host.locator(".host-view h1");
  const names = room.host.locator("[data-live] .score .name");
  const points = room.host.locator("[data-live] .score .pts");
  await expect(title).toContainText("Round 1");
  await expect(names).toHaveCount(1);
  await expect(points).toHaveText(/^0 /);
  const [round, roster] = [await title.innerText(), await names.allInnerTexts()];
  const sameRound = async () => {
    await expect(title).toHaveText(round);
    await expect(names).toHaveText(roster);
  };
  room.host.once("dialog", (d) => void d.accept());
  await room.host.locator("[data-top=home]").click();
  await room.host.locator(".resume", { hasText: "Back to arena" }).click();
  await sameRound();
  await room.host.reload();
  await room.host.locator(".resume", { hasText: "Back to arena" }).click();
  await sameRound();
  await answer(room.kid);
  await expect(points).toHaveText(/^[1-9]/);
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

test("a teacher whose arena is refused on reconnect is told it ended, without the retry notice", async ({
  browser,
}) => {
  const room = await arena(browser);
  room.relay.gone = true;
  await room.relay.socket?.close();
  await expect(room.host.getByRole("alert")).toContainText("connection was lost");
  await expect(room.host.locator(".linkdown")).toHaveCount(0);
  await room.close();
});

test("going back to an arena that has ended says so and opens no new one", async ({ browser }) => {
  const room = await arena(browser);
  await room.host.locator("[data-top=home]").click();
  const back = room.host.locator(".resume", { hasText: "Back to arena" });
  const code = await back.locator("b").innerText();
  room.relay.gone = true;
  await back.click();
  await expect(room.host.getByRole("alert")).toHaveText(`The arena ${code} has ended.`);
  // Had a new arena been asked for, this refusing relay would have left a retry here.
  await expect(room.host.locator("[data-act=retry]")).toHaveCount(0);
  await room.host.locator(".host-view [data-act=home]").click();
  await expect(room.host.locator("[data-act=host]")).toBeVisible();
  await expect(room.host.locator(".resume")).toHaveCount(0);
  await room.close();
});

test("a child who leaves a return still connecting stays where they went", async ({ browser }) => {
  const room = await arena(browser);
  await room.kid.locator("[data-top=home]").click();
  room.kidRelay.held = true;
  const joined = room.kidRelay.socket;
  await room.kid.locator(".resume", { hasText: "Back to arena" }).click();
  await expect.poll(() => room.kidRelay.socket !== joined).toBe(true);
  room.kid.once("dialog", (d) => void d.accept());
  await room.kid.locator("[data-top=home]").click();
  await expect(room.kid.locator(".home")).toBeVisible();
  await room.kidRelay.socket?.close({ code: 4000, reason: "no-room" });
  // The refusal has been handled once the dead seat is forgotten.
  await expect
    .poll(() => room.kid.evaluate(() => sessionStorage.getItem("gsr:v1:rejoinToken")))
    .toBeNull();
  await expect(room.kid.locator(".home")).toBeVisible();
  await expect(room.kid.locator("[data-code]")).toHaveCount(0);
  // Home was drawn before the refusal, so it still holds the button.
  await room.kid.locator(".resume").click();
  await expect(room.kid.locator(".resume")).toHaveCount(0);
  await expect(room.kid.locator(".home")).toBeVisible();
  await expect(room.kid.locator("[data-code]")).toHaveCount(0);
  await room.close();
});

test("a teacher's return button that went stale on Home opens no new arena", async ({
  browser,
}) => {
  const room = await arena(browser);
  await room.host.locator("[data-top=home]").click();
  const joined = room.relay.socket;
  room.relay.held = true;
  await room.host.locator(".resume").click();
  await expect.poll(() => room.relay.socket !== joined).toBe(true);
  await room.host.locator("[data-top=home]").click();
  await expect(room.host.locator(".resume")).toHaveCount(1);
  await room.relay.socket?.close({ code: 4000, reason: "no-room" });
  const saved = () => room.host.evaluate(() => sessionStorage.getItem("gsr:v1:hostSnapshot"));
  await expect.poll(saved).toBeNull();
  room.relay.held = false;
  await room.host.locator(".resume").click();
  await expect(room.host.locator(".resume")).toHaveCount(0);
  await expect(room.host.locator("[data-act=host]")).toBeVisible();
  expect(await saved()).toBeNull();
  await room.close();
});

test("a solo game asks before being left, from before its first answer", async ({ browser }) => {
  const kid = await open(browser);
  await toHome(kid.page);
  const boards = {
    sprint: ".eq",
    pinit: "[data-range]",
    pyramid: ".pyr-row",
    target: "[data-act=tile]",
  };
  for (const [game, board] of Object.entries(boards)) {
    await playGame(kid.page, game);
    // Each game's page loads on demand, and until it is up there is nothing to lose.
    await expect(kid.page.locator(board).first()).toBeVisible();
    const asked = kid.page.waitForEvent("dialog");
    void kid.page.locator("[data-top=home]").click();
    const dialog = await asked;
    expect(dialog.type(), game).toBe("confirm");
    await dialog.accept();
    await expect(kid.page.locator(".home")).toBeVisible();
  }
  await kid.context.close();
});
