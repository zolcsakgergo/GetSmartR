import { expect, test } from "@playwright/test";
import { CSP } from "../apps/web/headers.ts";
import { device } from "./support/room.ts";

// The build the server runs inherits this variable, so the same journey checks a pre-launch and a live build.
const live = process.env.GETSMARTR_GO_LIVE === "1";

test("the Worker serves the pages with the security headers, and noindex until go-live", async ({
  request,
}) => {
  const res = await request.get("/");
  expect(res.status()).toBe(200);
  const headers = res.headers();
  expect(headers).toMatchObject({
    // The policy's words are pinned beside their source; here, that the Worker sends it.
    "content-security-policy": CSP,
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
  });
  if (live) expect(headers["x-robots-tag"]).toBeUndefined();
  else expect(headers["x-robots-tag"]).toBe("noindex");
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
