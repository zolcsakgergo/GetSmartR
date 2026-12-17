import type { Browser, BrowserContext, Page } from "@playwright/test";

/** `gsrRooms` is the harness the web app puts on window; see apps/web/src/rooms.ts. */
export type Rooms = typeof import("../../apps/web/src/rooms.ts")["gsrRooms"];
declare global {
  interface Window {
    gsrRooms: Rooms;
  }
}

export interface Device {
  context: BrowserContext;
  page: Page;
}

/** Each kid and the host get their own browser context, as separate devices would. */
export async function device(
  browser: Browser,
  path = "/",
  prepare?: (page: Page) => void,
): Promise<Device> {
  const context = await browser.newContext();
  const page = await context.newPage();
  prepare?.(page);
  await page.goto(path);
  await page.waitForFunction(() => "gsrRooms" in window);
  return { context, page };
}

export const hostState = (d: Device) => d.page.evaluate(() => window.gsrRooms.hostState());
export const playerState = (d: Device) => d.page.evaluate(() => window.gsrRooms.playerState());

/** Makes a page answer every question for a kid until told otherwise: right answers, or wrong ones. */
export async function autoplay(d: Device, right = true): Promise<void> {
  await d.page.evaluate((r) => {
    const w = window as unknown as { __auto?: number };
    if (w.__auto) clearInterval(w.__auto);
    w.__auto = window.setInterval(() => window.gsrRooms.answerCurrent(r), 450);
  }, right);
}

export async function stopAutoplay(d: Device): Promise<void> {
  await d.page.evaluate(() => {
    const w = window as unknown as { __auto?: number };
    if (w.__auto) clearInterval(w.__auto);
    w.__auto = 0;
  });
}

/**
 * Stands in for kids who know every answer in a hosted game: it reads the answers from the host's tables, which only a
 * test can see, and sends each move through the kid's own page and the real relay.
 */
export async function playTable(
  host: Device,
  kids: Device[],
  game: string,
  nextAction: (game: string, state: unknown, seat: string) => Record<string, unknown> | null,
  until: () => Promise<boolean>,
): Promise<void> {
  const end = Date.now() + 50_000;
  while (!(await until())) {
    if (Date.now() > end) throw new Error("The hosted round did not finish");
    const tables = await host.page.evaluate(
      () => window.gsrRooms.hostState()?.round?.hosted?.tables ?? [],
    );
    for (const kid of kids) {
      const me = await playerState(kid);
      const seat = me?.id as string | null;
      const h = me?.round?.hosted;
      if (!seat || !h?.view || h.ack < h.seq) continue;
      const table = tables.find((t: { id: string }) => t.id === h.tableId);
      const action = table && nextAction(game, table.state, seat);
      if (action) await kid.page.evaluate((a) => window.gsrRooms.act(a), action);
    }
    await host.page.waitForTimeout(90);
  }
}
