import type { Browser, BrowserContext, Page } from "@playwright/test";

export interface Screen {
  context: BrowserContext;
  page: Page;
}

/** A kid's or teacher's device: its own browser context, so tab storage and connections are separate. */
export async function open(
  browser: Browser,
  opts: {
    width?: number;
    height?: number;
    path?: string;
    clipboard?: boolean;
    clock?: boolean;
  } = {},
): Promise<Screen> {
  const context = await browser.newContext({
    viewport: { width: opts.width ?? 390, height: opts.height ?? 800 },
    ...(opts.clipboard ? { permissions: ["clipboard-read", "clipboard-write"] } : {}),
  });
  if (opts.clock) await context.clock.install();
  const page = await context.newPage();
  await page.goto(opts.path ?? "/");
  await page.waitForSelector(".home, [data-code]");
  return { context, page };
}

/** The answer to an arithmetic or missing-number line such as "7 × 8 = ?" or "? + 5 = 12"; null for any other kind of question. */
export function solve(text: string): number | null {
  const m = /^(\S+) (\S+) (\S+) = (\S+)$/.exec(text.trim());
  if (!m) return null;
  const [, a, op, b, c] = m as unknown as [string, string, string, string, string];
  const n = (x: string) => Number(x.replace(",", "."));
  if (a === "?")
    return { "+": n(c) - n(b), "−": n(c) + n(b), "×": n(c) / n(b), "÷": n(c) * n(b) }[op] ?? null;
  if (b === "?")
    return { "+": n(c) - n(a), "−": n(a) - n(c), "×": n(c) / n(a), "÷": n(a) / n(c) }[op] ?? null;
  const results: Record<string, number> = {
    "+": n(a) + n(b),
    "−": n(a) - n(b),
    "×": n(a) * n(b),
    "÷": n(a) / n(b),
  };
  return results[op] ?? null;
}

const COMPARE_NAMES = {
  en: ["less than", "equal to", "greater than"],
  hu: ["kisebb, mint", "egyenlő", "nagyobb, mint"],
};

/** Answers the question on screen through its own controls: tiles for a comparison, the keypad for a number. */
export async function answer(page: Page, right = true, lang: "en" | "hu" = "en"): Promise<void> {
  const kind = (await page.locator(".kind").textContent()) ?? "";
  const equation = ((await page.locator(".eq").first().textContent()) ?? "").trim();
  if ((await page.locator(".tiles").count()) > 0) {
    const m = /^(\S+) \? (\S+)$/.exec(equation) as RegExpExecArray;
    const [x, y] = [Number(m[1]), Number(m[2])];
    const names = COMPARE_NAMES[lang];
    const truth = x < y ? 0 : x === y ? 1 : 2;
    await page
      .getByRole("button", { name: names[right ? truth : (truth + 1) % 3] as string, exact: true })
      .click();
  } else {
    // Solo practice also asks algebra, measures and word forms; those are answered with a miss, which the flow tolerates.
    const value = (solve(equation) ?? 0) + (right ? 0 : 1);
    for (const ch of String(value).replace(".", lang === "hu" ? "," : ".")) {
      await page.locator(`[data-key="${ch}"]`).click();
    }
    await page.locator("[data-act=submit]").click();
  }
  await page.waitForFunction(
    (before) => document.querySelector(".kind")?.textContent !== before,
    kind,
    { timeout: 10_000 },
  );
}

/** One answer as a child gives it, through the screen's own controls: a comparison by its tiles, anything else on the keypad. */
export async function respond(page: Page, right = true): Promise<void> {
  await page.waitForSelector(".eq", { timeout: 5000 });
  const line = ((await page.locator(".eq").first().textContent()) ?? "").trim();
  const cmp = /^(\S+) \? (\S+)$/.exec(line);
  if (cmp) {
    const [x, y] = [Number(cmp[1]), Number(cmp[2])];
    const truth = x < y ? 0 : x === y ? 1 : 2;
    const names = ["less than", "equal to", "greater than"];
    await page
      .getByRole("button", { name: names[right ? truth : (truth + 1) % 3] as string, exact: true })
      .click({ timeout: 5000 });
    return;
  }
  // A sum the helper cannot read, or whose answer the keypad cannot type, is sent as 0, which only costs the child that question.
  const solved = solve(line);
  const value = solved !== null && Number.isInteger(solved) && solved >= 0 ? solved : 0;
  for (const ch of String(value + (right ? 0 : 1)))
    await page.locator(`[data-key="${ch}"]`).click({ timeout: 5000 });
  await page.locator("[data-act=submit]").click({ timeout: 5000 });
}
