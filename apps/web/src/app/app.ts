// In the first load so the race and the class screen share one copy of the trail without giving it a chunk of its own,
// whose overhead puts the race over its size limit.
import "./zoo-trail.ts";
import { createBrowserMemory } from "@getsmartr/memory";
import { normalizeRoomCode, parseJoinFragment } from "@getsmartr/rooms";
import { announce, esc, wordmark } from "./dom.ts";
import { loadHelp } from "./help-link.ts";
import { heldSeat, homeScreen } from "./home.ts";
import { browserLang, lang, setLang, ui, word } from "./i18n.ts";
import { loadIdentity, type Me, reroll } from "./identity.ts";
import { joinScreen } from "./join.ts";
import { loading, stopLoading } from "./loading.ts";
import type { PickerGame } from "./picker.ts";
import type { Ctx, Screen, ScreenFactory } from "./screen.ts";

/** The page shell: header with the wordmark and language switch, one screen at a time, one live region. */
export function startApp(host: HTMLElement): void {
  const memory = createBrowserMemory();
  const saved = memory.get("lang");
  setLang(saved === "hu" || saved === "en" ? saved : browserLang());
  let me: Me = loadIdentity(memory);
  let screen: Screen | null = null;
  /** Whether the wait on screen is for How to play's own address. */
  let helping = false;

  host.innerHTML = `<a class="skip" href="#view" data-act-skip></a><header class="top"></header><main id="view" tabindex="-1"></main><div id="status" class="sr" role="status" aria-live="polite"></div>`;
  const header = host.querySelector<HTMLElement>(".top") as HTMLElement;
  const root = host.querySelector<HTMLElement>("#view") as HTMLElement;
  const skip = host.querySelector<HTMLElement>(".skip") as HTMLElement;

  const ctx: Ctx = {
    memory,
    root,
    go,
    announce,
    me: () => me,
    rerollMe: () => {
      me = reroll(memory);
      return me;
    },
    lang,
  };

  function drawHeader(): void {
    skip.textContent = ui("skipLink");
    header.innerHTML = `<button class="wordmark" type="button" data-top="home" aria-label="${esc(ui("app.name"))} · ${esc(ui("home"))}">${wordmark}</button>${screen?.solo ? `<button class="btn leave" type="button" data-top="leave">${esc(ui("back"))}</button>` : ""}<div class="row" role="group" aria-label="${esc(ui("language"))}">${(
      ["en", "hu"] as const
    )
      .map(
        (l) =>
          `<button class="btn" type="button" data-lang="${l}" lang="${l}" aria-pressed="${lang() === l}">${l.toUpperCase()}</button>`,
      )
      .join("")}</div>`;
  }

  function go(next: ScreenFactory): void {
    stopLoading();
    helping = false;
    screen?.destroy();
    screen = next(ctx);
    drawHeader();
    screen.render();
    document.title = ui("app.name");
    // Within the press that opened the screen, or a phone keeps its keyboard shut.
    (root.querySelector<HTMLElement>("[data-focus]") ?? root).focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  header.addEventListener("click", (e) => {
    const target = e.target as Element;
    const code = target.closest<HTMLElement>("[data-lang]")?.dataset.lang;
    if (code === "en" || code === "hu") {
      if (code === lang()) return;
      setLang(code);
      memory.set("lang", code);
      // Generated names belong to one language; the kid gets a fresh one in the new language.
      if (!screen?.keepsIdentity) me = reroll(memory);
      drawHeader();
      screen?.render();
      header.querySelector<HTMLElement>(`[data-lang="${code}"]`)?.focus();
      return;
    }
    if (
      target.closest("[data-top]") &&
      (!screen?.busy?.() ||
        confirm(word("A round is running. Leave it?", "Még tart a forduló. Kilépsz?")))
    )
      go(homeScreen);
  });
  root.addEventListener("click", (e) => {
    // The results of every game offer the next one, so the page opens it for all of them.
    const next = (e.target as Element).closest<HTMLElement>("[data-next]")?.dataset.next;
    if (next) {
      void loading(() => import("./practice.ts"), undefined, `game.${next}`).then((m) =>
        go((c) => m.practiceScreen(c, next as PickerGame)),
      );
      return;
    }
    const el = (e.target as Element).closest<HTMLElement>("[data-act]");
    if (el && !(el as HTMLButtonElement).disabled) screen?.act?.(el.dataset.act as string, el, e);
  });
  root.addEventListener("input", (e) => screen?.input?.(e));
  document.addEventListener("keydown", (e) => screen?.keydown?.(e));
  skip.addEventListener("click", (e) => {
    e.preventDefault();
    // While a wait hides the page, its panel stands in front of it.
    ((root.hidden && (root.previousElementSibling as HTMLElement)) || root).focus();
  });

  // A reload or Back gets the browser's own question; some phones skip it, and Home then offers the way back.
  addEventListener("beforeunload", (e) => {
    if (screen?.busy?.()) e.preventDefault();
  });

  drawHeader();
  const openLink = (): boolean => {
    // A link cut or changed on its way still opens the join screen, with whatever code it holds.
    const [, route, typed = ""] = location.hash.split("/");
    // How to play's own address, met after a reload or the browser's Forward.
    // A guide still on its way has nothing to say once its address is left.
    if (helping && route !== "help") {
      helping = false;
      stopLoading();
    }
    if (route === "help") {
      helping = true;
      void loading(
        () => loadHelp(homeScreen),
        () => {
          history.replaceState(null, "", location.pathname + location.search);
          go(homeScreen);
        },
        "ui.help",
      ).then(go);
      return true;
    }
    const link =
      parseJoinFragment(location.hash) ??
      (route === "join" ? { code: normalizeRoomCode(typed) ?? "", broken: true } : null);
    if (!link) return false;
    // An invitation to the arena this tab already sits in is no new one: Home offers the way back, and Back or
    // Forward onto it leaves a running screen alone.
    if (link.code !== heldSeat(ctx)) go((c) => joinScreen(c, link));
    else if (!screen?.busy?.()) go(homeScreen);
    return true;
  };
  // A link opened in a tab that is already running the page replaces the screen only when it is a join link.
  window.addEventListener("hashchange", () => {
    if (!openLink() && !screen) go(homeScreen);
  });
  if (!openLink()) go(homeScreen);
}
