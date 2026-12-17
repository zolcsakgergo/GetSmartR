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
