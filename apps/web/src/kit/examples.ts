import { generateName, rollIdentity, uniqueName } from "@getsmartr/rooms";
import "./kit.css";
import {
  bindCodeTiles,
  bindNumberPad,
  bindSegments,
  createNameDie,
  showChoiceResult,
} from "./controls";
import { createSticker } from "./stickers";

const copy = {
  en: {
    title: "A maths notebook for brave brains",
    intro: "Development examples · not a playable game",
    controls: "Controls",
    answer: "Choose an answer",
    right: "✓ Correct!",
    wrong: "✕ Try again",
    code: "Arena code",
    number: "Number pad",
    clear: "Clear",
    board: "Scores and awards",
    award: "Best streak",
    games: "Five game actions",
    actions: ["Risk 2 tokens", "Roll die", "Enter digit", "Claim hex", "Play card"],
    gameDetails: [
      "20 tokens",
      "18 / 60",
      "4 2 _ _ _ _",
      "9 land points · shared map",
      "3 decks · private hand",
    ],
    reroll: "New name",
    requested: "Name reroll requested",
    timer: "Timer",
    language: "Language",
    mode: "Example choice",
    first: "First",
    second: "Second",
  },
  hu: {
    title: "Matekos füzet bátor agyaknak",
    intro: "Fejlesztői példák · nem játszható játék",
    controls: "Vezérlők",
    answer: "Válassz választ",
    right: "✓ Helyes!",
    wrong: "✕ Próbáld újra",
    code: "Arénakód",
    number: "Számbillentyűzet",
    clear: "Törlés",
    board: "Pontok és díjak",
    award: "Leghosszabb sorozat",
    games: "Öt játékművelet",
    actions: [
      "2 zseton kockáztatása",
      "Dobj a kockával",
      "Számjegy megadása",
      "Mező elfoglalása",
      "Kártya kijátszása",
    ],
    gameDetails: [
      "20 zseton",
      "18 / 60",
      "4 2 _ _ _ _",
      "9 földpont · közös térkép",
      "3 pakli · saját kéz",
    ],
    reroll: "Új név",
    requested: "Új név kérése",
    timer: "Időzítő",
    language: "Nyelv",
    mode: "Példaválasztás",
    first: "Első",
    second: "Második",
  },
};
type Language = keyof typeof copy;
let language: Language = "en";
let me = rollIdentity(language);
/** Eight example players; two share a rolled name so the host's unique suffix is on show. */
function crew(lang: Language) {
  const taken = new Set<string>();
  const first = generateName(lang);
  return Array.from({ length: 8 }, (_, i) => {
    const id = rollIdentity(lang);
    const name = uniqueName(i === 1 ? first : i === 0 ? first : id.nickname, taken);
    taken.add(name);
    return { name, avatar: id.avatar, points: 1240 - i * 130 };
  });
}
let players = crew(language);
const root = document.querySelector<HTMLElement>("#kit");
if (!root) throw new Error("Missing kit root");
const mount = root;
function render() {
  const t = copy[language];
  document.documentElement.lang = language;
  mount.className = "kit";
  mount.innerHTML = `<header class="row space"><div class="wordmark">GetSmart<b>R</b></div><div class="row" role="group" aria-label="${t.language}"><button class="btn" data-lang="en" aria-pressed="${language === "en"}">EN</button><button class="btn" data-lang="hu" aria-pressed="${language === "hu"}">HU</button></div></header>
  <div class="grid"><section class="panel hero"><h1>${t.title}</h1><p>${t.intro}</p><div class="symbols" aria-hidden="true">× + ÷ =</div></section><section class="panel"><h2>${t.controls}</h2><div class="row"><span data-sticker></span><strong data-name>${me.nickname}</strong><span data-die></span><span aria-live="polite" data-die-status></span></div><div class="row" role="group" aria-label="${t.mode}"><button class="btn" data-segment aria-pressed="true">${t.first}</button><button class="btn" data-segment aria-pressed="false">${t.second}</button></div><label><span>${t.code}</span><input maxlength="6" data-code autocomplete="off"></label><div class="code" aria-hidden="true">${"<span> </span>".repeat(6)}</div></section></div>
  <div class="grid"><section class="panel"><h2>${t.answer}</h2><div class="timer" role="progressbar" aria-label="${t.timer}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="64"><span></span></div><h3>7 × 8 = ?</h3><div class="feedback" aria-live="polite"></div><div class="tiles">${[54, 56, 48, 63].map((n) => `<button class="btn choice" data-answer="${n}">${n}</button>`).join("")}</div></section><section class="panel"><h2>${t.number}</h2><input data-number inputmode="decimal" aria-label="${t.number}"><div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0, language === "hu" ? "," : "."].map((n) => `<button class="btn" data-digit="${n}">${n}</button>`).join("")}<button class="btn" data-clear>${t.clear}</button></div></section><section class="panel"><h2>${t.board}</h2><ol class="scores">${players.map((p, i) => `<li class="score"><span class="badge">${i + 1}</span><span data-score-sticker="${i}"></span><strong>${p.name}</strong><b>${p.points}</b></li>`).join("")}</ol><h3>★ ${t.award}</h3><p>7</p><div class="swatches">${Array.from({ length: 8 }, (_, i) => `<span style="background:var(--player-${i + 1})"></span>`).join("")}</div></section></div>
  <section class="panel"><h2>${t.games}</h2><div class="grid">${["Maths Fortune", "Archipelago", "Detectives", "Conquest", "Maths Tricks"].map((name, i) => `<div class="game-example"><h3>${name}</h3><p>${t.gameDetails[i]}</p><div class="game-art" aria-hidden="true">${["● ● ●", "⚄", "4 2 _ _ _ _", "⬡ ⬡ ⬡", "▤ ▤ ▤"][i]}</div><button class="btn primary" type="button" disabled>${t.actions[i]}</button></div>`).join("")}</div></section>`;
  mount.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((button) => {
    button.addEventListener("click", () => {
      language = button.dataset.lang as Language;
      me = rollIdentity(language);
      players = crew(language);
      render();
      mount.querySelector<HTMLButtonElement>(`[data-lang="${language}"]`)?.focus();
    });
  });
  const dieStatus = mount.querySelector<HTMLElement>("[data-die-status]");
  const dieHolder = mount.querySelector<HTMLElement>("[data-die]");
  if (!dieStatus || !dieHolder) throw new Error("Missing die example");
  dieHolder.append(
    createNameDie(t.reroll, () => {
      me = rollIdentity(language);
      render();
      mount.querySelector<HTMLButtonElement>(".die")?.focus();
      const status = mount.querySelector<HTMLElement>("[data-die-status]");
      if (status) status.textContent = `${t.requested}: ${me.nickname}`;
    }),
  );
  mount.querySelector("[data-sticker]")?.append(createSticker(me.avatar, "var(--player-4)"));
  mount.querySelectorAll<HTMLElement>("[data-score-sticker]").forEach((slot) => {
    const i = Number(slot.dataset.scoreSticker);
    slot.append(createSticker(players[i]?.avatar ?? "", `var(--player-${i + 1})`));
  });
  bindSegments(mount.querySelectorAll<HTMLButtonElement>("[data-segment]"));
  const code = mount.querySelector<HTMLInputElement>("[data-code]");
  const number = mount.querySelector<HTMLInputElement>("[data-number]");
  const feedback = mount.querySelector<HTMLElement>(".feedback");
  if (!code || !number || !feedback) throw new Error("Missing kit example control");
  bindCodeTiles(code, mount.querySelectorAll<HTMLElement>(".code span"));
  mount.querySelectorAll<HTMLButtonElement>("[data-answer]").forEach((button) => {
    button.addEventListener("click", () => {
      const right = button.dataset.answer === "56";
      showChoiceResult(mount.querySelectorAll<HTMLButtonElement>("[data-answer]"), button, right);
      feedback.textContent = right ? t.right : t.wrong;
    });
  });
  const clear = mount.querySelector<HTMLButtonElement>("[data-clear]");
  if (!clear) throw new Error("Missing clear control");
  bindNumberPad(number, mount.querySelectorAll<HTMLButtonElement>("[data-digit]"), clear);
}
render();
