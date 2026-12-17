// Intent: the hosting plan's proof (pages served by the local Worker, rooms joined through it) and its header list.
import { expect, test } from "@playwright/test";
import { device } from "./support/room.ts";

test("the Worker serves the pages with the security headers and noindex", async ({ request }) => {
  const res = await request.get("/");
  expect(res.status()).toBe(200);
  expect(res.headers()).toMatchObject({
    "content-security-policy": "default-src 'self'; connect-src 'self'; frame-ancestors 'none'",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "x-robots-tag": "noindex",
  });
});

test("/arena/health reports where the room objects live and nothing else", async ({ request }) => {
  const res = await request.get("/arena/health");
  expect(res.status()).toBe(200);
  // wrangler dev cannot pin a jurisdiction; the deployed Worker answers {"jurisdiction":"eu"}.
  expect(await res.json()).toEqual({ jurisdiction: null });
});

test("two browsers join a room through the local Worker on one origin, under the page's own CSP", async ({
  browser,
}) => {
  const csp: string[] = [];
  const watch = (p: import("@playwright/test").Page) =>
    p.on("console", (m) => {
      if (/content security policy/i.test(m.text())) csp.push(m.text());
    });
  const host = await device(browser, "/", watch);
  const { code } = await host.page.evaluate(() => window.gsrRooms.host());
  const kid = await device(browser, "/", watch);
  await kid.page.evaluate((c) => window.gsrRooms.join({ code: c }), code);
  await expect
    .poll(() =>
      host.page.evaluate(() => Object.keys(window.gsrRooms.hostState()?.players ?? {}).length),
    )
    .toBe(1);
  expect(csp).toEqual([]);
  await host.context.close();
  await kid.context.close();
});
