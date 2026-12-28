import { expect, type Locator, test } from "@playwright/test";
import { NAMESPACE } from "../packages/memory/src/index.ts";

// Read the actual screenshot so an eye painted the same colour as the quills counts as invisible.
async function eyeContrast(sticker: Locator): Promise<number[]> {
  await sticker.scrollIntoViewIfNeeded();
  const points = await sticker.evaluate((svg: SVGSVGElement) => {
    const rect = svg.getBoundingClientRect();
    const matrix = svg.getScreenCTM();
    if (!matrix) throw new Error("Sticker is not on screen");
    const point = (x: number) => {
      const p = new DOMPoint(x, 30).matrixTransform(matrix);
      return [(p.x - rect.x) / rect.width, (p.y - rect.y) / rect.height] as const;
    };
    return [25, 39].map((x) => [point(x - 4), point(x), point(x + 4)] as const);
  });
  const png = await sticker.screenshot();
  return sticker.page().evaluate(
    async ({ points, png }) => {
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
      if (!canvas) throw new Error("Cannot read the sticker screenshot");
      canvas.drawImage(image, 0, 0);
      const light = ([x, y]: readonly [number, number]) => {
        const pixel = canvas.getImageData(
          Math.round(x * image.width),
          Math.round(y * image.height),
          1,
          1,
        ).data;
        return pixel.subarray(0, 3).reduce((sum, channel) => sum + channel, 0) / 3;
      };
      return points.map(([left, centre, right]) => {
        const a = light(left) - light(centre);
        const b = light(right) - light(centre);
        return Math.max(Math.min(a, b), Math.min(-a, -b));
      });
    },
    { points, png: png.toString("base64") },
  );
}

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

// The classroom report saw the hedgehog's eyes merge into the quills on both screens.
test("both hedgehog eyes are visible in every player colour", async ({ page, context }) => {
  await page.goto("/");
  await page.locator("[data-act=host]").click();
  const digits = page.locator(".bigcode b");
  await expect(digits).toHaveCount(6);
  const code = (await digits.allTextContents()).join("");
  const names = ["Brave", "Swift", "Clever", "Happy", "Bright", "Kind", "Bold", "Calm"];
  for (const [i, adjective] of names.entries()) {
    const kid = await context.newPage();
    await kid.addInitScript(
      ({ prefix, values }) => {
        for (const [key, value] of Object.entries(values)) {
          sessionStorage.setItem(prefix + key, JSON.stringify(value));
        }
      },
      { prefix: NAMESPACE, values: { name: `${adjective} Hedgehog`, avatar: "🦔", lang: "en" } },
    );
    await kid.goto("/");
    await kid.locator("[data-act=join]").click();
    await kid.locator("[data-code]").fill(code);
    await kid.locator("[data-act=knock]").click();
    await expect(page.locator(".knocks li")).toHaveCount(i + 1);
  }
  await page.locator("[data-act=admitAll]").click();
  const stickers = page.locator('.crowdcard svg[data-avatar="🦔"]');
  await expect(stickers).toHaveCount(names.length);
  const colours = await stickers
    .locator(".body")
    .evaluateAll((bodies) => bodies.map((body) => getComputedStyle(body).fill));
  expect(new Set(colours).size).toBe(names.length);
  for (const [i, colour] of colours.entries()) {
    const contrast = await eyeContrast(stickers.nth(i));
    expect
      .soft(Math.min(...contrast), `Both eyes contrast with their surroundings on ${colour}`)
      .toBeGreaterThan(100);
  }
});
