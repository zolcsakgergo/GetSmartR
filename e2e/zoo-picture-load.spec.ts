import { expect, test } from "@playwright/test";
import { playGame, toHome } from "./support/picker.ts";
import { open } from "./support/screens.ts";

// GETS-143: repeated race draws while pictures load must not multiply load redraws.
test("a picture loading after repeated board draws causes one redraw", async ({ browser }) => {
  const kid = await open(browser);
  const { page } = kid;
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/zoo/board-56.webp", async (route) => {
    await held;
    await route.continue();
  });
  await page.addInitScript(() => {
    const counts = { draws: 0, loadDraws: -1 };
    Object.assign(window, { zooLoadCounts: counts });
    CanvasRenderingContext2D.prototype.setTransform = new Proxy(
      CanvasRenderingContext2D.prototype.setTransform,
      {
        apply(target, context: CanvasRenderingContext2D, args: number[]) {
          if (
            context.canvas.closest(".zoo-stage") &&
            args.length === 6 &&
            args[0] === 1 &&
            args[3] === 1 &&
            args[4] === 0 &&
            args[5] === 0
          )
            counts.draws++;
          return Reflect.apply(target, context, args);
        },
      },
    );
    window.Image = new Proxy(window.Image, {
      construct(target, args) {
        const image = Reflect.construct(target, args) as HTMLImageElement;
        image.addEventListener("load", () => {
          if (!image.src.endsWith("/zoo/board-56.webp")) return;
          const before = counts.draws;
          setTimeout(() => {
            counts.loadDraws = counts.draws - before;
          }, 0);
        });
        return image;
      },
    });
  });
  await page.reload();
  await toHome(page);
  await playGame(page, "zoo");
  await page.locator("[data-act=start]").click();
  const map = page.locator(".zoo-mini");
  for (let i = 0; i < 5; i++) await map.click();
  release();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { zooLoadCounts: { loadDraws: number } }).zooLoadCounts.loadDraws,
      ),
    )
    .toBe(1);
  await kid.context.close();
});
