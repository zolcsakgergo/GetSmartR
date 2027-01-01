import { t } from "@getsmartr/core";
import { announce } from "./dom.ts";

/**
 * The one panel for every wait on a download. It stands beside the page's main part, which it hides, so a screen
 * that redraws, or changes language, neither loses it nor starts the download again, and Back finds the screen as it
 * was. Both languages are in the markup and CSS shows the one in use.
 */

const both = (en: string, hu: string) => `<span lang="en">${en}</span><span lang="hu">${hu}</span>`;

let drop: (() => void) | undefined;
/** Takes the panel away and forgets the download it waited for. */
export const stopLoading = (): void => drop?.();

/** Whether this page's own script is gone from the server: another build has replaced it, old files and all. */
const updated = () =>
  fetch(document.querySelector<HTMLScriptElement>("script[type=module]")?.src as string, {
    method: "HEAD",
    cache: "no-store",
  }).then(
    (r) => r.status === 404,
    () => false,
  );

/**
 * Waits for `get`, showing the panel once that takes longer than a moment, and resolves with its result. It never
 * rejects: a failure or 15 s without an answer offers another try, and Back calls `back` and leaves the promise open.
 * A new wait takes the place of the one before. `name` is the catalog key of what is being opened.
 */
export function loading<T>(get: () => Promise<T>, back?: () => void, name?: string): Promise<T> {
  stopLoading();
  const root = document.getElementById("view") as HTMLElement;
  let used = document.activeElement as HTMLElement;
  const held = root.contains(used);
  // A redraw or a language switch behind the panel replaces the control; its stand-in carries the same name.
  const standIn = () => {
    const { fid, act } = used.dataset;
    return used.isConnected
      ? used
      : root.querySelector<HTMLElement>(`[data-fid="${fid}"],[data-act="${act}"]`) || root;
  };
  const restore = () => standIn().focus();
  return new Promise((done) => {
    let panel: HTMLElement | undefined;
    let attempt = 0;
    let failures = 0;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const halt = () => timers.forEach(clearTimeout);
    const find = (name: string) => panel?.querySelector(`[data-${name}]`) as HTMLElement;

    function show(step: "" | "slow" | "fail"): void {
      if (!panel) {
        panel = document.createElement("div");
        panel.className = "panel center loading";
        panel.tabIndex = -1;
        const button = (name: string, label: string, kind = "") =>
          `<button class="btn${kind}" type="button" data-${name}>${label}</button>`;
        panel.innerHTML = `${name ? `<h1 class="h2">${both(t("en", name), t("hu", name))}</h1>` : ""}<p class="lead">${both("Getting it ready…", "Előkészítés…")}</p><p class="slow">${both("It is taking longer than usual.", "A szokásosnál tovább tart.")}</p><p class="alert" data-fail></p><div class="row">${button("retry", both("Try again", "Újra"), " primary")}${button("back", both("Back", "Vissza"))}${button("reload", both("Reload", "Frissítés"))}</div>`;
        panel.onclick = (e) => {
          const b = (e.target as Element).closest("button");
          if (!b) return;
          if (b.matches("[data-reload]")) location.reload();
          else if (b.matches("[data-retry]")) {
            find("back").focus();
            run();
          } else {
            const inside = panel?.contains(document.activeElement);
            stopLoading();
            back?.();
            // Again, for a control that Back's own redraw brings back to use.
            if (inside) restore();
          }
        };
        // Focus moves only when the panel takes the place of what holds it now, or held it until a redraw disabled it.
        const at = document.activeElement as HTMLElement;
        const inside = root.contains(at);
        // Unless a redraw moved the keyboard off a control it disabled, which is still where Back returns to.
        if (inside && !standIn().matches(":disabled")) used = at;
        root.before(panel);
        root.hidden = true;
        if (inside || (held && at === document.body)) find("back").focus();
      }
      panel.dataset.step = step;
      // The panel's own words, in the language shown.
      if (step !== "fail")
        announce((panel.querySelector(step ? ".slow" : ".lead") as HTMLElement).innerText);
    }

    function fail(): void {
      const mine = ++attempt;
      halt();
      show("fail");
      const alert = find("fail");
      alert.setAttribute("role", "alert");
      alert.innerHTML = both(
        "It did not arrive. Check your connection.",
        "Nem érkezett meg. Ellenőrizd az internetkapcsolatot.",
      );
      if (++failures > 1) panel?.classList.add("stuck");
      void updated().then((yes) => {
        if (!yes || mine !== attempt) return;
        panel?.classList.add("stuck");
        // Another try asks for files that are gone: Back, to the way into the arena, comes first, and Reload stays
        // beside it.
        if (document.activeElement === find("retry")) find("back").focus();
        find("retry").remove();
        find("back").classList.add("primary");
        alert.innerHTML = both("GetSmartR has been updated.", "A GetSmartR frissült.");
      });
    }

    function run(): void {
      const mine = ++attempt;
      halt();
      if (panel) {
        find("fail").removeAttribute("role");
        show("");
      }
      timers = [
        setTimeout(show, 250, ""),
        setTimeout(show, 5000, "slow"),
        setTimeout(fail, 15_000),
      ];
      get().then(
        (value) => {
          if (mine !== attempt) return;
          stopLoading();
          done(value);
        },
        () => mine === attempt && fail(),
      );
    }

    drop = () => {
      drop = undefined;
      attempt++;
      halt();
      if (!panel) return;
      const inside = panel.contains(document.activeElement);
      panel.remove();
      root.hidden = false;
      if (inside) restore();
    };
    run();
  });
}

/** Whether to fetch ahead of a press: not for someone saving data, or on a 2G connection. */
export const spare = (): boolean => {
  const c = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } })
    .connection;
  return !c?.saveData && !c?.effectiveType?.includes("2g");
};

/** Tug's animals: a phone, held either way, gets the sheet at two thirds of the size. */
export const tugTeams = (): string =>
  `zoo/teams${Math.min(screen.width, screen.height) < 600 ? "-s" : ""}`;
