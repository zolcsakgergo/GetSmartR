import { expect, type Page, test } from "@playwright/test";
import { open, solve } from "./support/screens.ts";

// Zoo Escape: children race by answering, and may practise privately after three total misses.
test("classmates earn boosts, practise after capture and see only scores on the board", async ({
  browser,
}) => {
  const host = await open(browser, { width: 1280, clipboard: true });
  const bad: string[] = [];
  host.page.on("pageerror", (e) => bad.push(e.message));
  expect(
    await host.page.evaluate(() =>
      performance.getEntriesByType("resource").some((r) => r.name.includes("zoo")),
    ),
  ).toBe(false);
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids = await Promise.all([
    open(browser, { path: link, width: 360 }),
    open(browser, { path: link, width: 768 }),
    open(browser, { width: 390 }),
  ]);
  await kids[2]?.page.locator("[data-act=join]").click();
  await kids[2]?.page.locator("[data-code]").fill(new URL(link).hash.split("/")[2] ?? "");
  for (const k of kids) {
    k.page.on("pageerror", (e) => bad.push(e.message));
    await k.page.locator("[data-act=knock]").click();
  }
  await expect(host.page.locator(".knocks li")).toHaveCount(3);
  await host.page.locator("[data-act=admitAll]").click();
  const [a, b, c] = kids.map((k) => k.page) as [Page, Page, Page];
  await c.locator("[data-lang=hu]").click();
  await b.emulateMedia({ reducedMotion: "reduce" });
  await host.page.locator("[data-v=zoo]").click();
  await host.page.locator("[data-fid=skills-sum]").click();
  const skill = host.page.locator('[data-skill="add.within10"]');
  await skill.uncheck();
  await host.page.locator("[data-v=sprint]").click();
  await expect(skill).not.toBeChecked();
  await host.page.locator("[data-v=zoo]").click();
  await expect(skill).not.toBeChecked();
  await skill.check();
  await host.page.locator("[data-v=same-questions]").click();
  await host.page.locator("[data-act=start]").click();
  for (const p of [a, b, c]) await expect(p.locator(".zoo input")).toBeVisible();
  // Solo practice is a chunk of its own, so racing in a room never downloads it.
  for (const p of [a, b, c])
    expect(
      await p.evaluate(() =>
        performance.getEntriesByType("resource").some((r) => r.name.includes("/assets/zoo-solo-")),
      ),
    ).toBe(false);
  expect(await a.locator("[data-fact]").innerText()).toBe(
    await b.locator("[data-fact]").innerText(),
  );
  await expect(b.locator(".zoo canvas")).toBeHidden();
  // The runners are the studies' sprite pictures, not boxes; reduced motion shows none of them.
  await expect(a.locator(".zoo-stage .sprite")).toHaveCount(3);
  await expect(b.locator(".zoo-stage .sprite")).toHaveCount(0);
  const move = async (p: Page, yes: boolean) => {
    const label = (await p.locator("[data-fact]").innerText()).trim();
    const value = solve(label + " ?");
    expect(value).not.toBeNull();
    const before = await p.locator("[data-stats]").innerText();
    await p.locator(".zoo input").fill(String(Number(value) + Number(!yes)));
    await p.locator(".zoo input").press("Enter");
    await expect(p.locator("[data-stats]")).not.toHaveText(before);
  };
  await Promise.all([move(a, true), move(b, false), move(c, false)]);
  await c.reload();
  await c.locator("[data-act=join]").click();
  await c.locator("[data-code]").fill(new URL(link).hash.split("/")[2] ?? "");
  await c.locator("[data-act=knock]").click();
  await expect(c.locator("[data-stats]")).toContainText("1 / 3");
  await move(b, true);
  await move(b, false);
  await move(b, false);
  await expect(b.locator("[data-retry]")).toBeVisible();
  await b.locator("[data-retry]").click();
  const old = await b.locator("[data-stats]").innerText();
  await b
    .locator(".zoo input")
    .fill(String(solve((await b.locator("[data-fact]").innerText()).trim() + " ?")));
  await b.locator(".zoo input").press("Enter");
  await expect(
    b.getByRole("status").filter({ hasText: "Your score stays the same" }),
  ).toBeVisible();
  await expect(b.locator("[data-stats]")).toHaveText(old);
  await move(c, false);
  await move(c, false);
  for (let n = 1; n < 10; n++) await move(a, true);
  await expect(a.locator(".result .bigscore b")).toHaveText("10");
  await expect(host.page.locator("[data-board] .pts").first()).toContainText("10");
  await expect(host.page.locator("[data-board]")).not.toContainText(/caught|miss|wrong/i);
  expect(bad).toEqual([]);
  await host.page.locator("[data-act=again]").click();
  await host.page.locator("[data-v=own-level]").click();
  await host.page.locator("[data-act=start]").click();
  await expect(a.locator("[data-stats]")).toHaveText("0 / 10 boosts · 0 / 3 misses");
  for (const k of [host, ...kids]) await k.context.close();
});

// Bug: a teacher's reload within the host's save gap lost moves the children had already been shown as counted.
test("a teacher's reload keeps the boosts children were just shown", async ({ browser }) => {
  const host = await open(browser, { width: 1280, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids = await Promise.all([open(browser, { path: link }), open(browser, { path: link })]);
  for (const k of kids) await k.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(2);
  await host.page.locator("[data-act=admitAll]").click();
  await host.page.locator("[data-v=zoo]").click();
  await host.page.locator("[data-v=same-questions]").click();
  await host.page.locator("[data-act=start]").click();
  const boost = async (p: Page, shown: string) => {
    await expect(p.locator(".zoo input")).toBeVisible();
    const label = (await p.locator("[data-fact]").innerText()).trim();
    await p.locator(".zoo input").fill(String(solve(`${label} ?`)));
    await p.locator(".zoo input").press("Enter");
    await expect(p.locator("[data-stats]")).toContainText(shown);
  };
  await Promise.all(kids.map((k) => boost(k.page, "1 / 10")));
  await host.page.reload();
  await host.page.locator("[data-act=host]").click();
  await expect(host.page.locator("[data-board] .pts")).toHaveText(["1 boosts", "1 boosts"]);
  for (const k of kids) await boost(k.page, "2 / 10");
  for (const k of [host, ...kids]) await k.context.close();
});
