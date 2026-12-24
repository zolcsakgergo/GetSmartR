import { expect, test } from "@playwright/test";

test("approved octopus icons and English share metadata are served from the current origin", async ({
  page,
  request,
  baseURL,
}) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  expect(response?.headers()["x-content-type-options"]).toBe("nosniff");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    "Maths for brave brains. Play alone or race your class in a Brain Arena.",
  );
  const image = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(image).toBe(`${baseURL}/share.png`);
  const manifestResponse = await request.get("/site.webmanifest");
  expect(manifestResponse.status()).toBe(200);
  const manifest = await manifestResponse.json();
  expect(manifest.display).toBe("browser");
  for (const path of [
    "/favicon.ico",
    "/apple-touch-icon.png",
    "/icon-192.png",
    "/icon-512.png",
    "/icon-maskable-512.png",
    "/share.png",
  ]) {
    const asset = await request.get(path);
    expect(asset.status(), path).toBe(200);
    expect(asset.headers()["content-type"], path).toMatch(/^image\//);
  }
});
